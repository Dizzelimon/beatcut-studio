package app.beatcut.mobile;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import javax.net.ssl.HttpsURLConnection;
import org.json.JSONObject;

final class OpenRouterHttp implements OpenRouterProtocol.Transport {
    private volatile HttpsURLConnection active;
    private volatile boolean cancelled;
    void cancel() {
        cancelled = true;
        HttpsURLConnection c = active;
        if (c != null) new Thread(c::disconnect).start();
    }

    @Override public JSONObject send(String path, String key, JSONObject body) throws Exception {
        if (!("/auth/keys".equals(path) || "/key".equals(path) || "/models".equals(path) || "/chat/completions".equals(path)))
            throw new OpenRouterProtocol.Failure("invalid");
        return request("https://openrouter.ai/api/v1" + path, "Authorization", key == null ? null : "Bearer " + key,
            body, "/models".equals(path) ? 4 * 1024 * 1024 : 256 * 1024);
    }

    JSONObject post(KeyProvider provider, String key, JSONObject body) throws Exception {
        return request(provider.url, provider.header, provider.prefix + key, body, 256 * 1024);
    }

    private JSONObject request(String url, String header, String credential, JSONObject body, int limit) throws Exception {
        HttpsURLConnection c = (HttpsURLConnection) new URL(url).openConnection();
        active = c;
        try {
            if (cancelled) throw new OpenRouterProtocol.Failure("cancelled");
            c.setInstanceFollowRedirects(false);
            c.setUseCaches(false);
            c.setConnectTimeout(12000);
            c.setReadTimeout(60000);
            c.setRequestProperty("Accept", "application/json");
            if (credential != null) c.setRequestProperty(header, credential);
            if (body != null) {
                byte[] bytes = body.toString().getBytes(StandardCharsets.UTF_8);
                c.setRequestMethod("POST");
                c.setDoOutput(true);
                c.setRequestProperty("Content-Type", "application/json");
                c.setFixedLengthStreamingMode(bytes.length);
                try (OutputStream out = c.getOutputStream()) { out.write(bytes); }
            }
            int status = c.getResponseCode();
            if (status != 200) throw new OpenRouterProtocol.Failure("http" + status);

            try (InputStream in = c.getInputStream(); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
                byte[] buf = new byte[8192];
                int n;
                while ((n = in.read(buf)) != -1) {
                    if (cancelled || out.size() + n > limit) throw new OpenRouterProtocol.Failure("format");
                    out.write(buf, 0, n);
                }
                return new JSONObject(out.toString("UTF-8"));
            }
        } finally { active = null; c.disconnect(); }
    }
}
