package app.beatcut.mobile;

import android.Manifest;
import android.app.Activity;
import android.content.ClipData;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.graphics.Color;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.OpenableColumns;
import android.view.WindowInsets;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.ConcurrentHashMap;
import org.json.JSONObject;

public final class MainActivity extends Activity {
    static final String HOST = "appassets.androidplatform.net";
    static final String APP_URL = "https://" + HOST + "/beatcut/index.html";
    private static final int REQUEST_IMPORT = 2301;
    private static final int REQUEST_EXPORT = 2302;
    private static final int REQUEST_MIC = 2303;

    private WebView webView;
    private AndroidFileExport exporter;
    private AndroidVisualizerExport visualExporter;
    private OpenRouterBridge router;
    private KeyProviderBridge gemini;
    private KeyProviderBridge groq;
    private ValueCallback<Uri[]> choosingFile;
    private PermissionRequest micRequest;
    private boolean choosingMedia;
    private boolean choosingFolder;
    private boolean videoProcessing;
    private final ExecutorService videoWorker = Executors.newSingleThreadExecutor();
    private final Map<String, File> videoResults = new ConcurrentHashMap<>();

    @Override
    public void onCreate(Bundle state) {
        super.onCreate(state);
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.rgb(17, 17, 22));
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            root.setOnApplyWindowInsetsListener((view, insets) -> {
                Insets bars = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                Insets keyboard = insets.getInsets(WindowInsets.Type.ime());
                view.setPadding(bars.left, bars.top, bars.right, Math.max(bars.bottom, keyboard.bottom));
                return insets;
            });
        }
        setContentView(root);

        webView = new WebView(this);
        webView.setBackgroundColor(Color.rgb(17, 17, 22));
        root.addView(webView, new FrameLayout.LayoutParams(-1, -1));
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(true);
        settings.setAllowFileAccessFromFileURLs(false);
        settings.setAllowUniversalAccessFromFileURLs(false);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setSupportMultipleWindows(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setMediaPlaybackRequiresUserGesture(true);

        exporter = new AndroidFileExport(this);
        webView.addJavascriptInterface(exporter, "BeatCutAndroid");
        visualExporter = new AndroidVisualizerExport(this, exporter);
        webView.addJavascriptInterface(visualExporter, "BeatCutVideo");
        InterfaceLanguage language = new InterfaceLanguage();
        webView.addJavascriptInterface(language, "BeatCutLanguage");
        router = new OpenRouterBridge(this, language);
        webView.addJavascriptInterface(router, "BeatCutRouter");
        gemini = new KeyProviderBridge(this, language, new GeminiProvider());
        webView.addJavascriptInterface(gemini, "BeatCutGemini");
        groq = new KeyProviderBridge(this, language, new GroqProvider());
        webView.addJavascriptInterface(groq, "BeatCutGroq");
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                if (APP_URL.equals(request.getUrl().toString())) return false;
                if (request.isForMainFrame() && request.hasGesture()) MobileLinks.open(MainActivity.this, request.getUrl());
                return true;
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                if (APP_URL.equals(url)) return false;
                MobileLinks.open(MainActivity.this, Uri.parse(url));
                return true;
            }

            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                if ("GET".equals(request.getMethod()) && ("https://" + HOST + "/beatcut/releases.json").equals(url.toString())) {
                    return MobileLinks.releases();
                }
                return localResource(url);
            }
        });
        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onPermissionRequest(PermissionRequest request) {
                Uri origin = request.getOrigin();
                String[] resources = request.getResources();
                if (!"https".equals(origin.getScheme()) || !HOST.equals(origin.getHost()) || origin.getPort() != -1
                    || resources.length != 1 || !PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(resources[0]) || micRequest != null) {
                    request.deny();
                    return;
                }
                if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
                    request.grant(new String[] { PermissionRequest.RESOURCE_AUDIO_CAPTURE });
                } else {
                    micRequest = request;
                    requestPermissions(new String[] { Manifest.permission.RECORD_AUDIO }, REQUEST_MIC);
                }
            }

            @Override
            public void onPermissionRequestCanceled(PermissionRequest request) {
                if (micRequest == request) micRequest = null;
            }

            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (videoProcessing || choosingFile != null) {
                    callback.onReceiveValue(null);
                    return true;
                }
                choosingFile = callback;
                Intent open = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                open.addCategory(Intent.CATEGORY_OPENABLE);
                choosingMedia = false;
                choosingFolder = false;
                for (String type : params.getAcceptTypes()) {
                    // Only the audio picker extracts a soundtrack. Timeline import needs the original container.
                    if (type.contains("application/x-beatcut-folder")) choosingFolder = true;
                    if (type.contains("audio/")) choosingMedia = true;
                }
                if (choosingFolder) {
                    open = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
                } else if (choosingMedia) {
                    open.setType("*/*");
                    open.putExtra(Intent.EXTRA_MIME_TYPES, new String[] { "audio/*", "video/*", "application/octet-stream" });
                } else {
                    open.setType("*/*");
                }
                open.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                try {
                    startActivityForResult(open, REQUEST_IMPORT);
                } catch (RuntimeException exception) {
                    choosingFile = null;
                    callback.onReceiveValue(null);
                }
                return true;
            }
        });
        webView.loadUrl(APP_URL);
    }

    private WebResourceResponse localResource(Uri uri) {
        String path = uri.getPath();
        if (!"https".equals(uri.getScheme()) || !HOST.equals(uri.getHost()) || uri.getPort() != -1 || path == null) {
            return notFound();
        }
        if (path.matches("/beatcut/import/[a-f0-9-]{36}\\.wav")) {
            File file = videoResults.remove(path);
            if (file == null) return notFound();
            try {
                FileInputStream data = new FileInputStream(file);
                file.delete();
                return new WebResourceResponse("audio/wav", null, data);
            } catch (IOException exception) {
                file.delete();
                return notFound();
            }
        }
        boolean sound = path.matches("/beatcut/sounds/[a-z0-9-]+\\.(wav|flac|ogg|mp3)");
        if (!sound && !path.equals("/beatcut/index.html") && !path.matches("/beatcut/assets/[a-zA-Z0-9._-]+")) {
            return notFound();
        }

        String mime;
        if (path.endsWith(".html")) mime = "text/html";
        else if (path.endsWith(".js")) mime = "text/javascript";
        else if (path.endsWith(".css")) mime = "text/css";
        else if (path.endsWith(".png")) mime = "image/png";
        else if (sound && path.endsWith(".wav")) mime = "audio/wav";
        else if (sound && path.endsWith(".flac")) mime = "audio/flac";
        else if (sound && path.endsWith(".ogg")) mime = "audio/ogg";
        else if (sound && path.endsWith(".mp3")) mime = "audio/mpeg";
        else return notFound();

        try {
            InputStream data = getAssets().open("web/" + path.substring("/beatcut/".length()));
            Map<String, String> headers = new HashMap<>();
            headers.put("Content-Security-Policy",
                "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self'; worker-src 'self' blob:; object-src 'none'; frame-src 'none'; base-uri 'none'; form-action 'none'");
            headers.put("X-Content-Type-Options", "nosniff");
            return new WebResourceResponse(mime, mime.startsWith("text/") ? "UTF-8" : null, 200, "OK", headers, data);
        } catch (IOException exception) {
            return notFound();
        }
    }

    private WebResourceResponse notFound() {
        return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found", null, new ByteArrayInputStream(new byte[0]));
    }

    void openSaveDialog(String name, String mime) {
        Intent save = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        save.addCategory(Intent.CATEGORY_OPENABLE);
        save.setType(mime);
        save.putExtra(Intent.EXTRA_TITLE, name);
        try {
            startActivityForResult(save, REQUEST_EXPORT);
        } catch (RuntimeException exception) {
            exporter.complete(null, false);
        }
    }

    void notifyExport(String state) {
        if (isDestroyed() || webView == null) return;
        webView.evaluateJavascript("window.dispatchEvent(new CustomEvent('beatcut-export',{detail:'" + state + "'}))", null);
    }

    @Override
    @SuppressWarnings("deprecation")
    protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request == REQUEST_EXPORT) {
            exporter.complete(result == RESULT_OK && data != null ? data.getData() : null, result != RESULT_OK);
        } else if (request == REQUEST_IMPORT && choosingFile != null) {
            ValueCallback<Uri[]> callback = choosingFile;
            choosingFile = null;
            Uri chosen = result == RESULT_OK && data != null ? data.getData() : null;
            if (chosen == null && result == RESULT_OK && data != null) {
                ClipData clipData = data.getClipData();
                if (clipData != null && clipData.getItemCount() > 0) chosen = clipData.getItemAt(0).getUri();
            }
            if (chosen == null || !"content".equals(chosen.getScheme())) {
                callback.onReceiveValue(null);
            } else if (choosingFolder) {
                final Uri tree = chosen;
                choosingFile = callback;
                videoWorker.execute(() -> {
                    Uri[] resultFiles;
                    try { resultFiles = SampleFolder.collect(getContentResolver(), tree); }
                    catch (RuntimeException failure) { resultFiles = new Uri[0]; }
                    final Uri[] files = resultFiles;
                    runOnUiThread(() -> {
                        if (choosingFile != callback || isDestroyed()) return;
                        choosingFile = null;
                        if (files.length == 0) android.widget.Toast.makeText(MainActivity.this,
                            "Нет доступных сэмплов до 12 МБ. Выбери другую папку.", android.widget.Toast.LENGTH_LONG).show();
                        callback.onReceiveValue(files.length == 0 ? null : files);
                    });
                });
            } else if (choosingMedia && isVideo(chosen)) {
                callback.onReceiveValue(null);
                importVideo(chosen);
            } else {
                callback.onReceiveValue(new Uri[] { chosen });
            }
        }
    }

    @Override
    public void onRequestPermissionsResult(int request, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(request, permissions, results);
        if (request != REQUEST_MIC || micRequest == null) return;
        PermissionRequest pending = micRequest;
        micRequest = null;
        if (results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED) {
            pending.grant(new String[] { PermissionRequest.RESOURCE_AUDIO_CAPTURE });
        } else pending.deny();
    }

    private boolean isVideo(Uri uri) {
        String type = getContentResolver().getType(uri);
        if (type != null && type.startsWith("video/")) return true;
        if (type != null && type.startsWith("audio/")) return false;
        return displayName(uri).matches("(?i).*\\.(mp4|mkv|webm|mov|m4v|3gp|avi)$");
    }

    private String displayName(Uri uri) {
        try (Cursor cursor = getContentResolver().query(uri, new String[] { OpenableColumns.DISPLAY_NAME }, null, null, null)) {
            if (cursor != null && cursor.moveToFirst() && !cursor.isNull(0)) return cursor.getString(0);
        } catch (RuntimeException ignored) {
            return "Видео";
        }
        return "Видео";
    }

    private void importVideo(Uri uri) {
        videoProcessing = true;
        notifyVideo("{processing:true}");
        videoWorker.execute(() -> {
            File result = null;
            String error = null;
            String name = displayName(uri).replaceFirst("\\.[^.]+$", "") + ".wav";
            try {
                result = VideoAudio.extract(this, uri);
            } catch (IOException exception) {
                error = exception.getMessage();
            } catch (RuntimeException exception) {
                error = "Android не смог прочитать звук из этого видео.";
            }
            final File extracted = result;
            final String message = error;
            runOnUiThread(() -> {
                videoProcessing = false;
                if (isDestroyed()) {
                    if (extracted != null) extracted.delete();
                    return;
                }
                if (extracted == null) {
                    notifyVideo("{error:" + JSONObject.quote(message == null ? "Не удалось прочитать видео." : message) + "}");
                    return;
                }
                String path = "/beatcut/import/" + UUID.randomUUID() + ".wav";
                videoResults.put(path, extracted);
                notifyVideo("{url:" + JSONObject.quote("https://" + HOST + path) + ",name:" + JSONObject.quote(name) + "}");
                webView.postDelayed(() -> {
                    File unused = videoResults.remove(path);
                    if (unused != null) unused.delete();
                }, 60_000);
            });
        });
    }

    private void notifyVideo(String detail) {
        if (isDestroyed() || webView == null) return;
        webView.evaluateJavascript("window.dispatchEvent(new CustomEvent('beatcut-video',{detail:" + detail + "}))", null);
    }

    @Override
    protected void onPause() {
        if (webView != null) webView.evaluateJavascript("window.dispatchEvent(new Event('beatcut-background'))", null);
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        if (router != null) router.close();
        if (gemini != null) gemini.close();
        if (groq != null) groq.close();
        if (visualExporter != null) visualExporter.cancel();
        if (choosingFile != null) choosingFile.onReceiveValue(null);
        if (exporter != null) exporter.cancelFile();
        if (micRequest != null) micRequest.deny();
        micRequest = null;
        videoWorker.shutdownNow();
        for (File file : videoResults.values()) file.delete();
        videoResults.clear();
        if (webView != null) {
            webView.removeJavascriptInterface("BeatCutAndroid");
            webView.removeJavascriptInterface("BeatCutVideo");
            webView.removeJavascriptInterface("BeatCutLanguage");
            webView.removeJavascriptInterface("BeatCutRouter");
            webView.removeJavascriptInterface("BeatCutGemini");
            webView.removeJavascriptInterface("BeatCutGroq");
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }
}
