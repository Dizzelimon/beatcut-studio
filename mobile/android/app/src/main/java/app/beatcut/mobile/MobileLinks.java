package app.beatcut.mobile;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.webkit.WebResourceResponse;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;

final class MobileLinks {
    private static final String RELEASES_API =
        "https://api.github.com/repos/Dizzelimon/beatcut-studio/releases?per_page=30";
    private static final String RELEASE_VERSION = "[0-9]{1,4}\\.[0-9]{1,4}\\.[0-9]{1,4}";
    private static final int MAX_RELEASE_BYTES = 1024 * 1024;

    private MobileLinks() {}

    static WebResourceResponse releases() {
        HttpURLConnection connection = null;
        try {
            connection = (HttpURLConnection) new URL(RELEASES_API).openConnection();
            connection.setConnectTimeout(5000);
            connection.setReadTimeout(5000);
            connection.setInstanceFollowRedirects(false);
            connection.setUseCaches(false);
            connection.setRequestProperty("Accept", "application/vnd.github+json");
            connection.setRequestProperty("User-Agent", "BeatCut-Mobile");
            if (connection.getResponseCode() != HttpURLConnection.HTTP_OK) {
                return unavailable();
            }
            try (InputStream input = connection.getInputStream();
                 ByteArrayOutputStream output = new ByteArrayOutputStream()) {
                byte[] buffer = new byte[8192];
                int count;
                while ((count = input.read(buffer)) != -1) {
                    if (output.size() + count > MAX_RELEASE_BYTES) return unavailable();
                    output.write(buffer, 0, count);
                }
                return new WebResourceResponse("application/json", "UTF-8", 200, "OK",
                    null, new ByteArrayInputStream(output.toByteArray()));
            }
        } catch (IOException exception) {
            return unavailable();
        } finally {
            if (connection != null) connection.disconnect();
        }
    }

    private static WebResourceResponse unavailable() {
        return new WebResourceResponse("application/json", "UTF-8", 503, "Unavailable",
            null, new ByteArrayInputStream(new byte[0]));
    }

    static void open(Activity activity, Uri url) {
        if (!allowed(url)) return;
        try {
            activity.startActivity(new Intent(Intent.ACTION_VIEW, url).addCategory(Intent.CATEGORY_BROWSABLE));
        } catch (RuntimeException exception) {
            // The device may not have a browser enabled.
        }
    }

    private static boolean allowed(Uri url) {
        final String path = url.getPath();
        final String host = url.getHost();
        if (!"https".equals(url.getScheme()) || host == null || path == null ||
            url.getPort() != -1 || url.getUserInfo() != null || url.getQuery() != null ||
            path.contains("/../") || path.contains("/./")) return false;
        switch (host) {
            case "github.com":
                return path.matches("/Dizzelimon/beatcut-studio/releases/(?:tag/mobile-v" + RELEASE_VERSION
                    + "|download/mobile-v" + RELEASE_VERSION + "/beatcut-mobile-" + RELEASE_VERSION + "\\.apk)")
                    || path.matches("/(?:facebookincubator/Meta-open-sound|sfzinstruments/karoryfer\\.[a-z-]+"
                    + "|tidalcycles/sounds-tr808-fischer|sgossner/VCSL)(?:/tree/[a-f0-9]{40}(?:/[a-zA-Z0-9._/-]+)?)?");
            case "freepats.zenvoid.org":
                return path.equals("/Percussion/world-and-rare-percussion.html");
            case "opengameart.org":
                return path.matches("/content/[a-z0-9-]+");
            case "freesound.org":
                return path.matches("/people/[a-zA-Z0-9_-]+/sounds/[0-9]+/?");
            case "kenney.nl":
                return path.equals("/assets/impact-sounds") || path.equals("/assets/rpg-audio");
            case "archive.org":
                return path.equals("/details/108_bpm_breakbeat_to_use");
            default:
                return false;
        }
    }
}
