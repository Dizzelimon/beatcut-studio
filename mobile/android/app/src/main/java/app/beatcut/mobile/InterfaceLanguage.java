package app.beatcut.mobile;

import android.webkit.JavascriptInterface;

/** The editor owns the saved preference. Native dialogs follow its current language. */
final class InterfaceLanguage {
    private volatile String language = "ru";

    @JavascriptInterface public void select(String code) {
        language = "en".equals(code) || "es".equals(code) ? code : "ru";
    }

    String text(String ru, String en, String es) {
        switch (language) {
            case "en": return en;
            case "es": return es;
            default: return ru;
        }
    }
}
