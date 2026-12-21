package app.beatcut.mobile;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Paths;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.Base64;
import org.json.JSONArray;
import org.json.JSONObject;

/** Host-JVM tests. Replaces only the provider's HTTP replies, uses no account. */
public final class OpenRouterProtocolTest {
    private static void check(boolean ok) { if (!ok) throw new AssertionError(); }
    private static String encode(byte[] bytes) { return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes); }
    private static JSONObject model(String name, String price, boolean tools) throws Exception {
        return new JSONObject().put("id", name)
            .put("pricing", new JSONObject().put("prompt", "0").put("completion", price))
            .put("supported_parameters", new JSONArray().put("tool_choice").put(tools ? "tools" : "temperature"));
    }
    private static JSONObject models() throws Exception {
        return new JSONObject().put("data", new JSONArray()
            .put(model("bad/paid", "0", true)).put(model("bad/tools:free", "0", false))
            .put(model("bad/price:free", "0.001", true)).put(model("bad/unknown:free", "", true))
            .put(model("test/pinned:free", "0.00", true)).put(model("openrouter/free", "0", true)));
    }
    private static JSONObject completion(String fn) throws Exception {
        JSONObject parts = new JSONObject();
        JSONArray kick = new JSONArray(), hats = new JSONArray(), bass = new JSONArray(), cowbell = new JSONArray();
        for (int i = 0; i < 8; i++) {
            int s = i * 16;
            kick.put(new JSONArray().put(s).put(36).put(2).put(118));
            hats.put(new JSONArray().put(s + 2).put(76).put(1).put(85));
            bass.put(new JSONArray().put(s).put(i < 4 ? 33 : 36).put(4).put(103));
            cowbell.put(new JSONArray().put(s + 6).put(i < 4 ? 69 : 72).put(2).put(97));
        }
        parts.put("kick", kick).put("hats", hats).put("bass", bass).put("cowbell", cowbell);
        JSONObject tool = new JSONObject().put("type", "function").put("function",
            new JSONObject().put("name", fn).put("arguments", parts.toString()));
        JSONObject choice = new JSONObject().put("finish_reason", "tool_calls")
            .put("message", new JSONObject().put("tool_calls", new JSONArray().put(tool)));
        return new JSONObject().put("choices", new JSONArray().put(choice)).put("usage", new JSONObject().put("cost", 0));
    }
    private interface Checked { void run() throws Exception; }
    private static void rejects(Checked task, String reason) throws Exception {
        try { task.run(); throw new AssertionError("Expected " + reason); }
        catch (OpenRouterProtocol.Failure failure) { check(failure.getMessage().equals(reason)); }
    }
    public static void main(String[] args) throws Exception {
        if (args.length == 1) {
            JSONObject catalog = new JSONObject(new String(Files.readAllBytes(Paths.get(args[0])), StandardCharsets.UTF_8));
            System.out.println(OpenRouterProtocol.catalog((path, k, b) -> catalog));
            return;
        }
        OpenRouterProtocol.Login login = new OpenRouterProtocol.Login(1000, OpenRouterProtocolTest::encode);
        check(!login.url.contains("callback_url") && login.url.contains("code_challenge_method=S256"));
        OpenRouterProtocol.Transport auth = (path, key, body) -> {
            check(path.equals("/auth/keys") && key == null && body.getString("code").equals("test-code"));
            String verifier = body.getString("code_verifier");
            check(verifier.length() == 43 && !login.url.contains(verifier));
            String digest = encode(MessageDigest.getInstance("SHA-256").digest(verifier.getBytes(StandardCharsets.US_ASCII)));
            check(login.url.contains("code_challenge=" + digest + "&"));
            return new JSONObject().put("key", "fixture-credential");
        };
        String key = login.exchange("test-code", 1100, auth);
        rejects(() -> login.exchange("test-code", 1200, auth), "login");
        OpenRouterProtocol.Login expired = new OpenRouterProtocol.Login(1, OpenRouterProtocolTest::encode);
        rejects(() -> expired.exchange("test-code", 600001, auth), "login");
        String prompt = args.length == 3 ? args[0] : "drift phonk";
        String model = args.length == 3 ? args[1] : "openrouter/free";
        int bpm = args.length == 3 ? Integer.parseInt(args[2]) : 142;
        int[] calls = { 0 };
        OpenRouterProtocol.Transport http = (path, bearer, body) -> {
            if (path.equals("/models")) { check(bearer == null && body == null); return models(); }
            check(path.equals("/chat/completions") && key.equals(bearer));
            check(body.getString("model").equals(model) && !body.has("models"));
            JSONObject cap = body.getJSONObject("provider").getJSONObject("max_price");
            for (String p : new String[] { "prompt", "completion", "request" }) check(cap.getInt(p) == 0);
            check(body.getJSONObject("provider").getBoolean("require_parameters"));
            check(body.getJSONArray("messages").getJSONObject(1).getString("content").equals(prompt));
            check(body.getJSONArray("messages").getJSONObject(0).getString("content").contains(bpm + " BPM"));
            check(body.getJSONArray("tools").length() == 1 && !body.toString().contains(key));
            calls[0]++;
            return completion("write_midi_batch");
        };
        check(OpenRouterProtocol.catalog(http).equals(Arrays.asList("openrouter/free", "test/pinned:free")));
        rejects(() -> OpenRouterProtocol.compose(http, key, "bad/paid", prompt, bpm), "invalid");
        rejects(() -> OpenRouterProtocol.compose(http, key, "bad/price:free", prompt, bpm), "unavailable");
        rejects(() -> OpenRouterProtocol.compose((p, k, b) -> p.equals("/models") ? models() : completion("export"),
            key, model, prompt, bpm), "format");
        rejects(() -> OpenRouterProtocol.compose((p, k, b) -> p.equals("/models") ? models() :
            completion("write_midi_batch").put("usage", new JSONObject().put("cost", 1)), key, model, prompt, bpm), "price");
        String result = OpenRouterProtocol.compose(http, key, model, prompt, bpm);
        check(calls[0] == 1);
        System.out.println(result);
    }
}
