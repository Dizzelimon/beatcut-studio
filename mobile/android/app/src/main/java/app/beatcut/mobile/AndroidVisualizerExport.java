package app.beatcut.mobile;

import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.media.MediaCodec;
import android.media.MediaCodecInfo;
import android.media.MediaExtractor;
import android.media.MediaFormat;
import android.media.MediaMuxer;
import android.util.Base64;
import android.view.Surface;
import android.webkit.JavascriptInterface;
import java.io.BufferedOutputStream;
import java.io.DataInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.ByteBuffer;

public final class AndroidVisualizerExport {
    private static final String VIDEO = "video/avc";
    private static final String AUDIO = "audio/mp4a-latm";
    private static final int MAX_SECONDS = 180;
    private final MainActivity activity;
    private final AndroidFileExport files;
    private Render render;

    AndroidVisualizerExport(MainActivity activity, AndroidFileExport files) {
        this.activity = activity;
        this.files = files;
        File[] abandoned = activity.getCacheDir().listFiles((dir, name) -> name.startsWith("beatcut-visual-"));
        if (abandoned != null) for (File file : abandoned) file.delete();
    }

    @JavascriptInterface
    public synchronized String start(int width, int height, int fps, int frames, int sampleRate, int audioFrames) {
        if (render != null) return "Другой экспорт визуализации уже идёт.";
        boolean size = (width == height && (width == 720 || width == 1080))
            || (Math.min(width, height) == 720 && Math.max(width, height) == 1280)
            || (Math.min(width, height) == 1080 && Math.max(width, height) == 1920);
        if (!size || (fps != 24 && fps != 30 && fps != 60) ||
            (sampleRate != 44100 && sampleRate != 48000) || audioFrames < 1 || audioFrames > MAX_SECONDS * sampleRate ||
            frames < 1 || frames > MAX_SECONDS * fps || Math.abs((double) audioFrames * fps / sampleRate - frames) > 1.01) {
            return "Недопустимая длительность или формат видео.";
        }
        // PCM, encoded video, AAC, final mux and working space coexist in cache.
        long bitrate = Math.min(18_000_000L, (long) width * height * fps / 7);
        long estimate = audioFrames * 4L + (bitrate + 256_000L) * frames / (4L * fps) + 16L * 1024 * 1024;
        if (activity.getCacheDir().getUsableSpace() < estimate) return "Недостаточно места для MP4. Сократи петлю.";
        try {
            render = new Render(activity.getCacheDir(), width, height, fps, frames, sampleRate, audioFrames);
            return null;
        } catch (IOException | RuntimeException exception) {
            return "Устройство не смогло запустить H.264. Попробуй 720p и 30 кадров в секунду.";
        }
    }

    @JavascriptInterface
    public synchronized boolean audio(String encoded) {
        if (render == null || encoded == null || encoded.length() > 65536) return false;
        try {
            byte[] data = Base64.decode(encoded, Base64.DEFAULT);
            if (data.length == 0 || data.length % 4 != 0 || render.audioWritten + data.length > render.audioFrames * 4) return false;
            render.pcm.write(data);
            render.audioWritten += data.length;
            return true;
        } catch (IOException | IllegalArgumentException exception) {
            cancel();
            return false;
        }
    }

    @JavascriptInterface
    public synchronized String frame(String encoded) {
        if (render == null) return "Экспорт остановлен.";
        if (encoded == null || encoded.length() > 5 * 1024 * 1024 || render.number >= render.frames) return "Кадр не принят.";
        try {
            byte[] data = Base64.decode(encoded, Base64.DEFAULT);
            BitmapFactory.Options options = new BitmapFactory.Options();
            options.inJustDecodeBounds = true;
            BitmapFactory.decodeByteArray(data, 0, data.length, options);
            if (options.outWidth != render.width || options.outHeight != render.height
                || !"image/jpeg".equals(options.outMimeType)) return "Неверный размер или тип кадра.";
            options.inJustDecodeBounds = false;
            options.inPreferredConfig = Bitmap.Config.ARGB_8888;
            Bitmap bitmap = BitmapFactory.decodeByteArray(data, 0, data.length, options);
            if (bitmap == null) return "Кадр не удалось прочитать.";
            try {
                render.video.drain(false);
                render.gl.draw(bitmap, render.number * 1_000_000L / render.fps);
                render.number++;
                render.video.drain(false);
            } finally {
                bitmap.recycle();
            }
            return null;
        } catch (IOException | RuntimeException exception) {
            cancel();
            return "Не удалось закодировать кадр. Попробуй понизить разрешение или частоту кадров.";
        }
    }

    @JavascriptInterface
    public synchronized String finish(String name) {
        if (render == null || render.number != render.frames || render.audioWritten != render.audioFrames * 4) {
            return "Получены не все кадры или аудиосэмплы.";
        }
        Render done = render;
        render = null;
        try {
            done.pcm.close();
            done.video.codec.signalEndOfInputStream();
            done.video.drain(true);
            done.closeVideo();
            encodeAudio(done.raw, done.audioTrack, done.sampleRate, done.audioFrames * 4);
            combine(done.videoTrack, done.audioTrack, done.result);
            if (!files.publishVideo(done.result, name)) return "Сохранение занято. Дождись завершения предыдущего экспорта.";
            done.result = null;
            return null;
        } catch (IOException | RuntimeException exception) {
            return "Не удалось завершить MP4. Проверь свободное место и попробуй 720p.";
        } finally {
            done.close();
        }
    }

    @JavascriptInterface
    public synchronized void cancel() {
        if (render != null) {
            render.close();
            render = null;
        }
    }

    private static final class Render {
        File raw, audioTrack, videoTrack, result;
        MediaCodec codec;
        Surface surface;
        EncoderSurface gl;
        Encoder video;
        BufferedOutputStream pcm;
        final int width, height, fps, frames, sampleRate, audioFrames;
        int audioWritten;
        int number;

        Render(File cache, int width, int height, int fps, int frames, int sampleRate, int audioFrames) throws IOException {
            this.width = width;
            this.height = height;
            this.fps = fps;
            this.frames = frames;
            this.sampleRate = sampleRate;
            this.audioFrames = audioFrames;
            try {
                raw = temp(cache, ".pcm");
                audioTrack = temp(cache, ".m4a");
                videoTrack = temp(cache, ".mp4");
                result = temp(cache, ".mp4");
                pcm = new BufferedOutputStream(new FileOutputStream(raw));
                MediaFormat format = MediaFormat.createVideoFormat(VIDEO, width, height);
                format.setInteger(MediaFormat.KEY_COLOR_FORMAT, MediaCodecInfo.CodecCapabilities.COLOR_FormatSurface);
                format.setInteger(MediaFormat.KEY_BIT_RATE, (int) Math.min(18_000_000, (long) width * height * fps / 7));
                format.setInteger(MediaFormat.KEY_FRAME_RATE, fps);
                format.setInteger(MediaFormat.KEY_I_FRAME_INTERVAL, 1);
                if (android.os.Build.VERSION.SDK_INT >= 29) format.setInteger(MediaFormat.KEY_MAX_B_FRAMES, 0);
                codec = MediaCodec.createEncoderByType(VIDEO);
                codec.configure(format, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE);
                surface = codec.createInputSurface();
                codec.start();
                gl = new EncoderSurface(surface, width, height);
                video = new Encoder(codec, videoTrack);
            } catch (IOException | RuntimeException failure) {
                close();
                throw failure;
            }
        }

        void closeVideo() {
            if (gl != null) gl.close();
            gl = null;
            if (video != null) video.close();
            video = null;
            releaseCodec(codec);
            codec = null;
            if (surface != null) surface.release();
            surface = null;
        }

        void close() {
            closeVideo();
            try { if (pcm != null) pcm.close(); } catch (IOException ignored) { }
            if (raw != null) raw.delete();
            if (audioTrack != null) audioTrack.delete();
            if (videoTrack != null) videoTrack.delete();
            if (result != null) result.delete();
        }
    }

    private static File temp(File cache, String suffix) throws IOException {
        return File.createTempFile("beatcut-visual-", suffix, cache);
    }

    private static void releaseCodec(MediaCodec codec) {
        if (codec == null) return;
        try { codec.stop(); } catch (RuntimeException ignored) { }
        try { codec.release(); } catch (RuntimeException ignored) { }
    }

    private static final class Encoder implements AutoCloseable {
        final MediaCodec codec;
        private final MediaMuxer muxer;
        private final MediaCodec.BufferInfo info = new MediaCodec.BufferInfo();
        private int track = -1;
        private boolean ended;

        Encoder(MediaCodec codec, File target) throws IOException {
            this.codec = codec;
            muxer = new MediaMuxer(target.getPath(), MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4);
        }

        void drain(boolean finish) throws IOException {
            long deadline = android.os.SystemClock.elapsedRealtime() + 7000;
            while (!ended) {
                int index = codec.dequeueOutputBuffer(info, finish ? 10_000 : 0);
                if (index == MediaCodec.INFO_TRY_AGAIN_LATER) {
                    if (!finish) return;
                    if (android.os.SystemClock.elapsedRealtime() >= deadline) throw new IOException("Codec timeout");
                } else if (index == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
                    if (track != -1) throw new IOException("Video format changed");
                    track = muxer.addTrack(codec.getOutputFormat());
                    muxer.start();
                } else if (index >= 0) {
                    try {
                        ByteBuffer packet = codec.getOutputBuffer(index);
                        if (info.size > 0 && (info.flags & MediaCodec.BUFFER_FLAG_CODEC_CONFIG) == 0) {
                            if (track < 0 || packet == null) throw new IOException("Missing encoded data");
                            packet.position(info.offset);
                            packet.limit(info.offset + info.size);
                            muxer.writeSampleData(track, packet, info);
                        }
                        ended = (info.flags & MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0;
                    } finally {
                        codec.releaseOutputBuffer(index, false);
                    }
                }
            }
        }

        @Override public void close() {
            try { if (track >= 0) muxer.stop(); } catch (RuntimeException ignored) { }
            try { muxer.release(); } catch (RuntimeException ignored) { }
        }
    }

    private static void encodeAudio(File raw, File target, int rate, int bytes) throws IOException {
        MediaCodec codec = MediaCodec.createEncoderByType(AUDIO);
        try {
            MediaFormat format = MediaFormat.createAudioFormat(AUDIO, rate, 2);
            format.setInteger(MediaFormat.KEY_BIT_RATE, 192_000);
            format.setInteger(MediaFormat.KEY_AAC_PROFILE, MediaCodecInfo.CodecProfileLevel.AACObjectLC);
            codec.configure(format, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE);
            codec.start();
            try (Encoder encoder = new Encoder(codec, target);
                 DataInputStream stream = new DataInputStream(new FileInputStream(raw))) {
                byte[] block = new byte[8192];
                int sent = 0;
                for (;;) {
                    int slot;
                    long deadline = android.os.SystemClock.elapsedRealtime() + 5000;
                    do {
                        encoder.drain(false);
                        slot = codec.dequeueInputBuffer(20_000);
                        if (slot < 0 && android.os.SystemClock.elapsedRealtime() >= deadline) {
                            throw new IOException("AAC encoder did not accept input");
                        }
                    } while (slot < 0);
                    long time = (sent / 4L) * 1_000_000L / rate;
                    if (sent == bytes) {
                        codec.queueInputBuffer(slot, 0, 0, time, MediaCodec.BUFFER_FLAG_END_OF_STREAM);
                        break;
                    }
                    ByteBuffer input = codec.getInputBuffer(slot);
                    if (input == null) throw new IOException("Missing AAC input buffer");
                    input.clear();
                    int size = Math.min(Math.min(bytes - sent, block.length), input.remaining()) & ~3;
                    if (size == 0) throw new IOException("Invalid AAC input buffer");
                    stream.readFully(block, 0, size);
                    input.put(block, 0, size);
                    codec.queueInputBuffer(slot, 0, size, time, 0);
                    sent += size;
                }
                encoder.drain(true);
            }
        } finally {
            releaseCodec(codec);
        }
    }

    private static void combine(File video, File audio, File output) throws IOException {
        MediaExtractor pixels = new MediaExtractor();
        MediaExtractor sound = new MediaExtractor();
        MediaMuxer muxer = new MediaMuxer(output.getPath(), MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4);
        try {
            pixels.setDataSource(video.getPath());
            sound.setDataSource(audio.getPath());
            if (pixels.getTrackCount() != 1 || sound.getTrackCount() != 1) throw new IOException("Missing MP4 tracks");
            int videoIndex = muxer.addTrack(pixels.getTrackFormat(0));
            int audioIndex = muxer.addTrack(sound.getTrackFormat(0));
            pixels.selectTrack(0);
            sound.selectTrack(0);
            muxer.start();
            ByteBuffer bytes = ByteBuffer.allocateDirect(6 * 1024 * 1024);
            MediaCodec.BufferInfo packet = new MediaCodec.BufferInfo();
            for (;;) {
                long v = pixels.getSampleTime();
                long a = sound.getSampleTime();
                if (v < 0 && a < 0) break;
                boolean isVideo = v >= 0 && (a < 0 || v <= a);
                MediaExtractor source = isVideo ? pixels : sound;
                bytes.clear();
                int size = source.readSampleData(bytes, 0);
                if (size < 0 || size > bytes.capacity()) throw new IOException("Invalid MP4 packet");
                int flags = (source.getSampleFlags() & MediaExtractor.SAMPLE_FLAG_SYNC) != 0 ? MediaCodec.BUFFER_FLAG_KEY_FRAME : 0;
                packet.set(0, size, isVideo ? v : a, flags);
                muxer.writeSampleData(isVideo ? videoIndex : audioIndex, bytes, packet);
                source.advance();
            }
            muxer.stop();
        } finally {
            pixels.release();
            sound.release();
            muxer.release();
        }
    }
}
