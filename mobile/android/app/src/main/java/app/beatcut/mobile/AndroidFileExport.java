package app.beatcut.mobile;

import android.net.Uri;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import java.io.BufferedInputStream;
import java.io.BufferedOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.util.Locale;

public final class AndroidFileExport {
    private static final int MAX_BYTES = 96 * 1024 * 1024;
    private static final int MAX_CHUNK = 65536;
    private final MainActivity activity;
    private File stage;
    private OutputStream output;
    private int expected;
    private int written;
    private boolean pending;
    private String name;
    private String mime;

    AndroidFileExport(MainActivity activity) {
        this.activity = activity;
        File[] abandoned = activity.getCacheDir().listFiles((dir, name) -> name.startsWith("beatcut-export-"));
        if (abandoned != null) for (File file : abandoned) file.delete();
    }

    @JavascriptInterface
    public synchronized boolean beginFile(String name, String mime, int size) {
        if (stage != null || size < 1 || size > MAX_BYTES || !allowed(name, mime)) return false;
        try {
            stage = File.createTempFile("beatcut-export-", ".tmp", activity.getCacheDir());
            output = new BufferedOutputStream(new FileOutputStream(stage));
            this.name = name;
            this.mime = mime;
            expected = size;
            written = 0;
            return true;
        } catch (IOException exception) {
            cancelFile();
            return false;
        }
    }

    @JavascriptInterface
    public synchronized boolean appendChunk(String encoded) {
        if (output == null || encoded == null || encoded.length() > MAX_CHUNK) return false;
        try {
            byte[] bytes = Base64.decode(encoded, Base64.DEFAULT);
            if (bytes.length == 0 || written + bytes.length > expected) return false;
            output.write(bytes);
            written += bytes.length;
            return true;
        } catch (IOException | IllegalArgumentException exception) {
            return false;
        }
    }

    @JavascriptInterface
    public synchronized boolean chooseDestination() {
        if (output == null || written != expected) return false;
        try {
            output.close();
        } catch (IOException exception) {
            cancelFile();
            return false;
        }
        output = null;
        pending = true;
        final String filename = name;
        final String type = mime;
        activity.runOnUiThread(() -> activity.openSaveDialog(filename, type));
        return true;
    }

    synchronized boolean publishVideo(File file, String name) {
        if (stage != null || !allowed(name, "video/mp4") || !file.isFile() || file.length() == 0) return false;
        stage = file;
        pending = true;
        activity.runOnUiThread(() -> activity.openSaveDialog(name, "video/mp4"));
        return true;
    }

    void complete(Uri destination, boolean cancelled) {
        final File saved;
        synchronized (this) {
            if (!pending) return;
            saved = stage;
            pending = false;
        }
        if (destination == null || !"content".equals(destination.getScheme())) {
            cancelFile();
            activity.notifyExport(cancelled ? "cancelled" : "failed");
            return;
        }
        new Thread(() -> {
            boolean success = false;
            try (BufferedInputStream input = new BufferedInputStream(new FileInputStream(saved));
                 OutputStream target = activity.getContentResolver().openOutputStream(destination, "wt")) {
                if (target == null) throw new IOException("No output stream");
                byte[] bytes = new byte[65536];
                int count;
                while ((count = input.read(bytes)) != -1) target.write(bytes, 0, count);
                target.flush();
                success = true;
            } catch (IOException | RuntimeException exception) {
                success = false;
            } finally {
                cancelFile();
            }
            final boolean result = success;
            activity.runOnUiThread(() -> activity.notifyExport(result ? "saved" : "failed"));
        }, "BeatCut file export").start();
    }

    @JavascriptInterface
    public synchronized void cancelFile() {
        try {
            if (output != null) output.close();
        } catch (IOException ignored) {
            // Always remove the temporary file.
        }
        output = null;
        if (stage != null) stage.delete();
        stage = null;
        pending = false;
    }

    private static boolean allowed(String name, String mime) {
        if (name == null || name.length() > 100 || name.contains("/") || name.contains("\\") || name.contains("..") || mime == null) return false;
        String lower = name.toLowerCase(Locale.ROOT);
        return (lower.endsWith(".wav") && mime.equals("audio/wav"))
            || (lower.endsWith(".mp3") && mime.equals("audio/mpeg"))
            || (lower.endsWith(".zip") && mime.equals("application/zip"))
            || (lower.endsWith(".mid") && mime.equals("application/octet-stream"))
            || (lower.endsWith(".viz") && mime.equals("application/octet-stream"))
            || (lower.endsWith(".mp4") && mime.equals("video/mp4"));
    }
}
