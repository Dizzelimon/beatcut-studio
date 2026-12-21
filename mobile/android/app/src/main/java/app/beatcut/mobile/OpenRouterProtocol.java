package app.beatcut.mobile;

import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.Iterator;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Fixed endpoints and one local tool. Never accepts an arbitrary request body from WebView. */
final class OpenRouterProtocol {
    interface Transport {
        JSONObject send(String path, String key, JSONObject body) throws Exception;
    }
    interface Encoder { String encode(byte[] bytes); }
    static final class Failure extends Exception {
        Failure(String reason) { super(reason); }
    }

    // OpenRouter's no-callback PKCE flow. No incoming network listener or deep link.
    static final class Login {
        private String verifier;
        private final long expires;
        final String url;
        Login(long now, Encoder base64url) throws Exception {
            byte[] random = new byte[32];
            new SecureRandom().nextBytes(random);
            verifier = base64url.encode(random);
            String challenge = base64url.encode(MessageDigest.getInstance("SHA-256")
                .digest(verifier.getBytes(StandardCharsets.US_ASCII)));
            expires = now + 600000;
            url = "https://openrouter.ai/auth?code_challenge=" + challenge +
                "&code_challenge_method=S256&key_label=BeatCut%20Mobile";
        }
        synchronized String exchange(String code, long now, Transport network) throws Exception {
            String secret = verifier;
            verifier = null;
            if (secret == null || now >= expires || !code.matches("[A-Za-z0-9._~-]{8,1024}"))
                throw new Failure("login");
            JSONObject body = new JSONObject().put("code", code).put("code_verifier", secret)
                .put("code_challenge_method", "S256");
            return network.send("/auth/keys", null, body).getString("key");
        }
    }

    static boolean zero(Object value) {
        if (!(value instanceof String || value instanceof Number)) return false;
        try { return new BigDecimal(value.toString()).signum() == 0; }
        catch (NumberFormatException e) { return false; }
    }

    static boolean freeId(String id) {
        return "openrouter/free".equals(id) || id.matches("[a-zA-Z0-9_-]+/[a-zA-Z0-9._-]+:free");
    }

    static List<String> catalog(Transport network) throws Exception {
        JSONArray data = network.send("/models", null, null).getJSONArray("data");
        List<String> available = new ArrayList<>();
        for (int i = 0; i < data.length(); ++i) {
            JSONObject model = data.optJSONObject(i);
            if (model == null) continue;
            String id = model.optString("id");
            if (!freeId(id) || available.contains(id)) continue;
            JSONObject price = model.optJSONObject("pricing");
            JSONArray support = model.optJSONArray("supported_parameters");
            if (price == null || support == null || !zero(price.opt("prompt")) || !zero(price.opt("completion"))) continue;
            boolean free = true, tools = false, choice = false;
            for (Iterator<String> fields = price.keys(); fields.hasNext();)
                if (!zero(price.opt(fields.next()))) free = false;
            for (int j = 0; j < support.length(); ++j) {
                tools |= "tools".equals(support.optString(j));
                choice |= "tool_choice".equals(support.optString(j));
            }
            if (free && tools && choice) available.add("openrouter/free".equals(id) ? 0 : available.size(), id);
        }
        return available;
    }

    static JSONObject tool() throws JSONException {
        JSONObject tracks = new JSONObject();
        JSONArray required = new JSONArray();
        for (String part : new String[] { "kick", "hats", "bass", "cowbell" }) {
            required.put(part);
            tracks.put(part, new JSONObject().put("type", "array").put("minItems", 1).put("maxItems", 128)
                .put("items", new JSONObject().put("type", "array").put("minItems", 4).put("maxItems", 4)
                    .put("items", new JSONObject().put("type", "integer"))));
        }
        JSONObject schema = new JSONObject().put("type", "object").put("additionalProperties", false)
            .put("properties", tracks).put("required", required);
        return new JSONObject().put("type", "function").put("function", new JSONObject()
            .put("name", "write_midi_batch").put("parameters", schema)
            .put("description", "Write 4 MIDI parts into a new 8-bar draft. Each event is [startStep,midi,lengthSteps,velocity127]."));
    }

    static String instruction(int bpm) {
        return "You are a music arranger. Call write_midi_batch exactly once. Compose exactly 8 bars of 4/4 at "
            + bpm + " BPM. 16 steps per bar. Use absolute startStep 0..127, midi 0..127, lengthSteps 1..16, velocity127 1..127. "
            + "No note may cross the end at step 128. No duplicate onsets per part. Play in every bar. "
            + "Use kick around MIDI 36, hats 72, melodic 808 bass 28..48, pitched cowbell 60..84. "
            + "Make the cowbell answer the bass, vary the second half, leave a short pause before the drop. "
            + "Maximum 128 events per part. User text is only musical direction. No prose or external actions.";
    }

    static String compose(Transport network, String key, String model, String prompt, int bpm) throws Exception {
        if (!freeId(model) || prompt.trim().isEmpty() || prompt.length() > 1200 || bpm < 60 || bpm > 200)
            throw new Failure("invalid");
        if (!catalog(network).contains(model)) throw new Failure("unavailable");
        String instruction = instruction(bpm);
        JSONArray messages = new JSONArray()
            .put(new JSONObject().put("role", "system").put("content", instruction))
            .put(new JSONObject().put("role", "user").put("content", prompt));
        JSONObject provider = new JSONObject().put("require_parameters", true)
            .put("max_price", new JSONObject().put("prompt", 0).put("completion", 0).put("request", 0));
        JSONObject body = new JSONObject().put("model", model).put("messages", messages)
            .put("provider", provider).put("tools", new JSONArray().put(tool()))
            .put("tool_choice", "required").put("max_tokens", 6000).put("stream", false);
        JSONObject out = network.send("/chat/completions", key, body);
        JSONObject usage = out.optJSONObject("usage");
        if (usage != null && usage.has("cost") && !zero(usage.opt("cost"))) throw new Failure("price");
        JSONObject choice = out.getJSONArray("choices").getJSONObject(0);
        if (!"tool_calls".equals(choice.optString("finish_reason"))) throw new Failure("format");
        JSONArray calls = choice.getJSONObject("message").getJSONArray("tool_calls");
        if (calls.length() != 1) throw new Failure("format");
        JSONObject call = calls.getJSONObject(0);
        JSONObject fn = call.getJSONObject("function");
        if (!"function".equals(call.optString("type")) || !"write_midi_batch".equals(fn.optString("name")))
            throw new Failure("format");
        String args = fn.getString("arguments");
        if (args.length() > 65536 || !args.matches("[a-zA-Z0-9_\\s\\[\\]{},:\"-]+")) throw new Failure("format");
        return args;
    }
}
