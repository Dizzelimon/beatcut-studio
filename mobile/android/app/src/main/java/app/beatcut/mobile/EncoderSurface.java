package app.beatcut.mobile;

import android.graphics.Bitmap;
import android.opengl.EGL14;
import android.opengl.EGLConfig;
import android.opengl.EGLContext;
import android.opengl.EGLDisplay;
import android.opengl.EGLExt;
import android.opengl.EGLSurface;
import android.opengl.GLES20;
import android.opengl.GLUtils;
import android.view.Surface;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.FloatBuffer;

final class EncoderSurface implements AutoCloseable {
    private static final int EGL_RECORDABLE_ANDROID = 0x3142;
    private final int width;
    private final int height;
    private final FloatBuffer vertices = ByteBuffer.allocateDirect(16 * Float.BYTES)
        .order(ByteOrder.nativeOrder()).asFloatBuffer();
    private EGLDisplay display = EGL14.EGL_NO_DISPLAY;
    private EGLContext context = EGL14.EGL_NO_CONTEXT;
    private EGLSurface surface = EGL14.EGL_NO_SURFACE;
    private int program;
    private int texture;

    EncoderSurface(Surface target, int width, int height) {
        this.width = width;
        this.height = height;
        vertices.put(new float[] {-1, -1, 0, 1, 1, -1, 1, 1, -1, 1, 0, 0, 1, 1, 1, 0}).position(0);
        try {
            display = EGL14.eglGetDisplay(EGL14.EGL_DEFAULT_DISPLAY);
            if (display == EGL14.EGL_NO_DISPLAY || !EGL14.eglInitialize(display, new int[2], 0, new int[2], 0)) {
                throw new IllegalStateException("Не удалось открыть графический кодировщик.");
            }
            int[] attributes = {
                EGL14.EGL_RED_SIZE, 8, EGL14.EGL_GREEN_SIZE, 8, EGL14.EGL_BLUE_SIZE, 8,
                EGL14.EGL_RENDERABLE_TYPE, EGL14.EGL_OPENGL_ES2_BIT,
                EGL14.EGL_SURFACE_TYPE, EGL14.EGL_WINDOW_BIT,
                EGL_RECORDABLE_ANDROID, 1, EGL14.EGL_NONE,
            };
            EGLConfig[] config = new EGLConfig[1];
            int[] count = new int[1];
            if (!EGL14.eglChooseConfig(display, attributes, 0, config, 0, 1, count, 0) || count[0] == 0) {
                throw new IllegalStateException("Устройство не поддерживает графический ввод видео.");
            }
            context = EGL14.eglCreateContext(display, config[0], EGL14.EGL_NO_CONTEXT,
                new int[] {EGL14.EGL_CONTEXT_CLIENT_VERSION, 2, EGL14.EGL_NONE}, 0);
            surface = EGL14.eglCreateWindowSurface(display, config[0], target, new int[] {EGL14.EGL_NONE}, 0);
            bind();
            try {
                program = program();
                int[] textures = new int[1];
                GLES20.glGenTextures(1, textures, 0);
                texture = textures[0];
                GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, texture);
                GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_MIN_FILTER, GLES20.GL_LINEAR);
                GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_MAG_FILTER, GLES20.GL_LINEAR);
                GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_WRAP_S, GLES20.GL_CLAMP_TO_EDGE);
                GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_WRAP_T, GLES20.GL_CLAMP_TO_EDGE);
                GLES20.glTexImage2D(GLES20.GL_TEXTURE_2D, 0, GLES20.GL_RGBA, width, height, 0, GLES20.GL_RGBA, GLES20.GL_UNSIGNED_BYTE, null);
                if (GLES20.glGetError() != GLES20.GL_NO_ERROR) throw new IllegalStateException("Не удалось выделить видеокадр.");
            } finally {
                unbind();
            }
        } catch (RuntimeException failure) {
            close();
            throw failure;
        }
    }

    void draw(Bitmap bitmap, long timeUs) {
        bind();
        try {
            GLES20.glViewport(0, 0, width, height);
            GLES20.glUseProgram(program);
            GLES20.glActiveTexture(GLES20.GL_TEXTURE0);
            GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, texture);
            GLUtils.texSubImage2D(GLES20.GL_TEXTURE_2D, 0, 0, 0, bitmap);
            GLES20.glUniform1i(GLES20.glGetUniformLocation(program, "frame"), 0);
            int position = GLES20.glGetAttribLocation(program, "position");
            int uv = GLES20.glGetAttribLocation(program, "coords");
            GLES20.glEnableVertexAttribArray(position);
            GLES20.glEnableVertexAttribArray(uv);
            vertices.position(0);
            GLES20.glVertexAttribPointer(position, 2, GLES20.GL_FLOAT, false, 16, vertices);
            vertices.position(2);
            GLES20.glVertexAttribPointer(uv, 2, GLES20.GL_FLOAT, false, 16, vertices);
            GLES20.glDrawArrays(GLES20.GL_TRIANGLE_STRIP, 0, 4);
            if (GLES20.glGetError() != GLES20.GL_NO_ERROR
                || !EGLExt.eglPresentationTimeANDROID(display, surface, timeUs * 1000)
                || !EGL14.eglSwapBuffers(display, surface)) {
                throw new IllegalStateException("Не удалось передать кадр кодировщику.");
            }
        } finally {
            unbind();
        }
    }

    private void bind() {
        if (context == EGL14.EGL_NO_CONTEXT || surface == EGL14.EGL_NO_SURFACE
            || !EGL14.eglMakeCurrent(display, surface, surface, context)) {
            throw new IllegalStateException("Видеокодировщик не принял поверхность.");
        }
    }

    private void unbind() {
        EGL14.eglMakeCurrent(display, EGL14.EGL_NO_SURFACE, EGL14.EGL_NO_SURFACE, EGL14.EGL_NO_CONTEXT);
    }

    private static int shader(int kind, String code) {
        int shader = GLES20.glCreateShader(kind);
        GLES20.glShaderSource(shader, code);
        GLES20.glCompileShader(shader);
        int[] status = new int[1];
        GLES20.glGetShaderiv(shader, GLES20.GL_COMPILE_STATUS, status, 0);
        if (status[0] == 0) {
            GLES20.glDeleteShader(shader);
            throw new IllegalStateException("Не удалось подготовить кадр для кодирования.");
        }
        return shader;
    }

    private static int program() {
        int vertex = shader(GLES20.GL_VERTEX_SHADER,
            "attribute vec2 position;attribute vec2 coords;varying vec2 uv;void main(){gl_Position=vec4(position,0.,1.);uv=coords;}");
        int fragment = shader(GLES20.GL_FRAGMENT_SHADER,
            "precision mediump float;uniform sampler2D frame;varying vec2 uv;void main(){gl_FragColor=texture2D(frame,uv);}");
        int program = GLES20.glCreateProgram();
        GLES20.glAttachShader(program, vertex);
        GLES20.glAttachShader(program, fragment);
        GLES20.glLinkProgram(program);
        GLES20.glDeleteShader(vertex);
        GLES20.glDeleteShader(fragment);
        int[] status = new int[1];
        GLES20.glGetProgramiv(program, GLES20.GL_LINK_STATUS, status, 0);
        if (status[0] == 0) throw new IllegalStateException("Не удалось собрать видеокадр.");
        return program;
    }

    @Override public void close() {
        if (display == EGL14.EGL_NO_DISPLAY) return;
        unbind();
        if (surface != EGL14.EGL_NO_SURFACE) EGL14.eglDestroySurface(display, surface);
        if (context != EGL14.EGL_NO_CONTEXT) EGL14.eglDestroyContext(display, context);
        EGL14.eglTerminate(display);
        display = EGL14.EGL_NO_DISPLAY;
    }
}
