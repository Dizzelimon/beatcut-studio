package app.beatcut.mobile;

import org.json.JSONArray;
import org.json.JSONObject;
import app.beatcut.mobile.OpenRouterProtocol.Failure;

/** A single direct model and a single local function per request. No discovery, routing or fallback. */
abstract class KeyProvider {
    final String name, model, keys, billing, url, header, prefix;
    KeyProvider(String name, String model, String keys, String billing, String url, String header, String prefix) {
        this.name = name;
        this.model = model;
        this.keys = keys;
        this.billing = billing;
        this.url = url;
        this.header = header;
        this.prefix = prefix;
    }

    interface Post { JSONObject send(JSONObject body) throws Exception; }
    abstract boolean acceptsKey(String key);
    abstract JSONObject invoke(Post post, JSONObject function, String direction, String prompt, int limit) throws Exception;

    // Free plan is a property of the account. A successful tool call alone cannot certify billing.
    final void probe(Post post, boolean freeConfirmed) throws Exception {
        if (!freeConfirmed) throw new Failure("plan");
        JSONObject schema = new JSONObject().put("type", "object")
            .put("properties", new JSONObject().put("bars", new JSONObject().put("type", "integer")))
            .put("required", new JSONArray().put("bars"));
        JSONObject function = new JSONObject().put("name", "check_midi").put("parameters", schema)
            .put("description", "Confirm the requested bar count. No external actions.");
        JSONObject args = invoke(post, function, "Call check_midi exactly once.", "Set bars to 8.", 512);
        if (args.length() != 1 || !(args.opt("bars") instanceof Number) || args.getDouble("bars") != 8)
            throw new Failure("tools");
    }

    final String compose(Post post, boolean freeConfirmed, String selected, String prompt, int bpm) throws Exception {
        if (!freeConfirmed) throw new Failure("plan");
        if (!model.equals(selected) || prompt == null || prompt.trim().isEmpty() || prompt.length() > 1200
            || bpm < 60 || bpm > 200) throw new Failure("invalid");
        JSONObject fn = OpenRouterProtocol.tool().getJSONObject("function");
        JSONObject args = invoke(post, fn, OpenRouterProtocol.instruction(bpm), prompt, 4096);
        String notes = args.toString();
        // Full event shape, ranges and eight-bar coverage are checked in buildDraft before persistence.
        if (notes.length() > 65536 || args.length() != 4) throw new Failure("format");
        for (String part : new String[] { "kick", "hats", "bass", "cowbell" })
            if (args.optJSONArray(part) == null) throw new Failure("format");
        return notes;
    }
}
