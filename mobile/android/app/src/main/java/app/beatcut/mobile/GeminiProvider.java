package app.beatcut.mobile;

import org.json.JSONArray;
import org.json.JSONObject;
import app.beatcut.mobile.OpenRouterProtocol.Failure;

final class GeminiProvider extends KeyProvider {
    private static final String MODEL = "gemini-3.1-flash-lite";

    GeminiProvider() {
        super("Gemini", MODEL, "https://aistudio.google.com/apikey", "https://aistudio.google.com/projects",
            "https://generativelanguage.googleapis.com/v1beta/models/" + MODEL + ":generateContent", "x-goog-api-key", "");
    }

    @Override boolean acceptsKey(String key) {
        return key.matches("(AIza|AQ)[a-zA-Z0-9._-]{12,508}");
    }

    private JSONObject text(String value) throws Exception {
        return new JSONObject().put("parts", new JSONArray().put(new JSONObject().put("text", value)));
    }

    @Override JSONObject invoke(Post post, JSONObject function, String direction, String prompt, int limit) throws Exception {
        String name = function.getString("name");
        // Gemini accepts the JSON Schema variant of FunctionDeclaration.
        function.put("parametersJsonSchema", function.remove("parameters"));
        JSONObject calling = new JSONObject().put("mode", "ANY").put("allowedFunctionNames", new JSONArray().put(name));
        JSONObject body = new JSONObject().put("systemInstruction", text(direction))
            .put("contents", new JSONArray().put(text(prompt).put("role", "user")))
            .put("tools", new JSONArray().put(new JSONObject().put("functionDeclarations", new JSONArray().put(function))))
            .put("toolConfig", new JSONObject().put("functionCallingConfig", calling))
            .put("generationConfig", new JSONObject().put("maxOutputTokens", limit));
        JSONArray choices = post.send(body).optJSONArray("candidates");
        if (choices == null || choices.length() != 1 || !"STOP".equals(choices.getJSONObject(0).optString("finishReason")))
            throw new Failure("tools");
        JSONArray parts = choices.getJSONObject(0).getJSONObject("content").getJSONArray("parts");
        JSONObject result = null;
        for (int i = 0; i < parts.length(); ++i) {
            JSONObject part = parts.getJSONObject(i);
            if (part.optBoolean("thought") && !part.has("functionCall")) continue;
            JSONObject call = part.optJSONObject("functionCall");
            if (result != null || call == null || !name.equals(call.optString("name"))) throw new Failure("tools");
            result = call.getJSONObject("args");
        }
        if (result == null) throw new Failure("tools");
        return result;
    }
}
