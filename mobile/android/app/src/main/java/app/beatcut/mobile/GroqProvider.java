package app.beatcut.mobile;

import org.json.JSONArray;
import org.json.JSONObject;
import app.beatcut.mobile.OpenRouterProtocol.Failure;

final class GroqProvider extends KeyProvider {
    GroqProvider() {
        super("Groq", "openai/gpt-oss-120b", "https://console.groq.com/keys",
            "https://console.groq.com/settings/limits", "https://api.groq.com/openai/v1/chat/completions",
            "Authorization", "Bearer ");
    }

    @Override boolean acceptsKey(String key) {
        return key.matches("gsk_[a-zA-Z0-9_-]{12,508}");
    }

    @Override JSONObject invoke(Post post, JSONObject function, String direction, String prompt, int limit) throws Exception {
        JSONArray messages = new JSONArray()
            .put(new JSONObject().put("role", "system").put("content", direction))
            .put(new JSONObject().put("role", "user").put("content", prompt));
        JSONObject tool = new JSONObject().put("type", "function").put("function", function);
        JSONObject request = new JSONObject().put("model", model).put("messages", messages)
            .put("tools", new JSONArray().put(tool)).put("tool_choice", "required")
            .put("max_completion_tokens", limit).put("reasoning_effort", "low")
            .put("include_reasoning", false).put("stream", false);
        JSONObject response = post.send(request);
        JSONArray choices = response.optJSONArray("choices");
        if (!model.equals(response.optString("model")) || choices == null || choices.length() != 1)
            throw new Failure("tools");
        JSONObject choice = choices.getJSONObject(0);
        if (!"tool_calls".equals(choice.optString("finish_reason"))) throw new Failure("tools");
        JSONArray calls = choice.getJSONObject("message").optJSONArray("tool_calls");
        if (calls == null || calls.length() != 1) throw new Failure("tools");
        JSONObject call = calls.getJSONObject(0);
        if (!"function".equals(call.optString("type"))) throw new Failure("tools");
        JSONObject fn = call.getJSONObject("function");
        if (!function.getString("name").equals(fn.optString("name")) || !(fn.opt("arguments") instanceof String))
            throw new Failure("tools");
        String raw = fn.getString("arguments").trim();
        if (raw.length() > 65536 || !raw.startsWith("{") || !raw.endsWith("}")) throw new Failure("format");
        return new JSONObject(raw);
    }
}
