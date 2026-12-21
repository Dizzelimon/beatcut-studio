package app.beatcut.mobile;

import org.json.JSONArray;
import org.json.JSONObject;
import app.beatcut.mobile.OpenRouterProtocol.Failure;

/** Host-JVM fixtures for the real request builders and response validators. No live credentials. */
public final class KeyProviderTest {
    private static KeyProvider provider;
    private static void check(boolean ok) { if (!ok) throw new AssertionError(); }
    private interface Checked { void run() throws Exception; }
    private static void rejects(Checked task, String reason) throws Exception {
        try { task.run(); throw new AssertionError("Expected " + reason); }
        catch (Failure e) { check(reason.equals(e.getMessage())); }
    }

    private static JSONObject response(String name, JSONObject payload, int count) throws Exception {
        if (provider instanceof GroqProvider) {
            JSONArray calls = new JSONArray();
            for (int i = 0; i < count; ++i)
                calls.put(new JSONObject().put("type", "function").put("function",
                    new JSONObject().put("name", name).put("arguments", payload.toString())));
            JSONObject choice = new JSONObject().put("finish_reason", count == 0 ? "stop" : "tool_calls")
                .put("message", new JSONObject().put("tool_calls", calls));
            return new JSONObject().put("model", provider.model).put("choices", new JSONArray().put(choice));
        }
        JSONObject call = new JSONObject().put("name", name).put("args", payload);
        JSONArray parts = new JSONArray();
        for (int i = 0; i < count; ++i) parts.put(new JSONObject().put("functionCall", call));
        if (count == 0) parts.put(new JSONObject().put("text", "no call"));
        JSONObject candidate = new JSONObject().put("finishReason", "STOP")
            .put("content", new JSONObject().put("parts", parts));
        return new JSONObject().put("candidates", new JSONArray().put(candidate));
    }

    private static void verify(JSONObject body, String name, String prompt) throws Exception {
        JSONArray tools = body.getJSONArray("tools");
        check(tools.length() == 1);
        if (provider instanceof GroqProvider) {
            check(body.getString("model").equals(provider.model) && !body.has("models") && !body.has("service_tier"));
            check(body.getString("tool_choice").equals("required"));
            JSONObject tool = tools.getJSONObject(0);
            check(tool.getString("type").equals("function"));
            check(tool.getJSONObject("function").getString("name").equals(name));
            check(body.getJSONArray("messages").getJSONObject(1).getString("content").equals(prompt));
            return;
        }
        check(tools.getJSONObject(0).length() == 1);
        JSONArray functions = tools.getJSONObject(0).getJSONArray("functionDeclarations");
        check(functions.length() == 1 && name.equals(functions.getJSONObject(0).getString("name")));
        check(functions.getJSONObject(0).has("parametersJsonSchema"));
        JSONObject config = body.getJSONObject("toolConfig").getJSONObject("functionCallingConfig");
        check(config.getString("mode").equals("ANY") && config.getJSONArray("allowedFunctionNames").getString(0).equals(name));
        check(body.getJSONArray("contents").getJSONObject(0).getJSONArray("parts").getJSONObject(0).getString("text").equals(prompt));
    }

    public static void main(String[] args) throws Exception {
        provider = "Groq".equals(args[0]) ? new GroqProvider() : new GeminiProvider();
        KeyProvider p = provider;
        check(p.name.equals(args[0]));
        if (p instanceof GroqProvider) {
            check(p.header.equals("Authorization") && p.prefix.equals("Bearer "));
            check(p.url.equals("https://api.groq.com/openai/v1/chat/completions"));
        } else {
            check(p.header.equals("x-goog-api-key") && p.url.endsWith("/" + p.model + ":generateContent"));
        }
        check(p.acceptsKey("gsk_mock_for_testing") == (p instanceof GroqProvider));
        check(p.acceptsKey("AQ.mock_for_testing") == (p instanceof GeminiProvider));
        check(!p.acceptsKey("sk-or-mock_for_testing"));
        KeyProvider.Post never = body -> { throw new AssertionError("unexpected network"); };
        rejects(() -> p.probe(never, false), "plan");
        JSONObject eight = new JSONObject().put("bars", 8);
        rejects(() -> p.probe(body -> response("check_midi", eight, 0), true), "tools");
        rejects(() -> p.probe(body -> response("check_midi", eight, 2), true), "tools");
        rejects(() -> p.probe(body -> response("wrong", eight, 1), true), "tools");
        rejects(() -> p.probe(body -> response("check_midi", new JSONObject().put("bars", "8"), 1), true), "tools");
        rejects(() -> p.compose(never, false, p.model, "kick", 142), "plan");
        rejects(() -> p.compose(never, true, "paid/auto", "kick", 142), "invalid");
        rejects(() -> p.compose(body -> response("check_midi", eight, 1), true, p.model, "kick", 142), "tools");
        if (p instanceof GroqProvider) {
            rejects(() -> p.probe(body -> response("check_midi", eight, 1).put("model", "other"), true), "tools");
        }
        int[] requests = {0};
        rejects(() -> p.compose(body -> { requests[0]++; throw new Failure("http429"); },
            true, p.model, "kick", 142), "http429");
        check(requests[0] == 1);
        if (args.length == 1) {
            p.probe(body -> {
                verify(body, "check_midi", "Set bars to 8.");
                return response("check_midi", eight, 1);
            }, true);
            System.out.println(p.model);
            return;
        }
        String midi = OpenRouterProtocolTest.completion("write_midi_batch").getJSONArray("choices")
            .getJSONObject(0).getJSONObject("message").getJSONArray("tool_calls").getJSONObject(0)
            .getJSONObject("function").getString("arguments");
        System.out.println(p.compose(body -> {
            verify(body, "write_midi_batch", args[1]);
            check(body.toString().contains(args[3] + " BPM"));
            return response("write_midi_batch", new JSONObject(midi), 1);
        }, true, args[2], args[1], Integer.parseInt(args[3])));
    }
}
