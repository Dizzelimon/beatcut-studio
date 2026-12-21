package app.beatcut.mobile;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.text.InputType;
import android.util.Base64;
import android.view.View;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.widget.EditText;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

final class OpenRouterBridge {
    private final Activity activity;
    private final InterfaceLanguage lang;
    private final OpenRouterVault vault;
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private final Handler ui = new Handler(Looper.getMainLooper());
    private OpenRouterHttp active;
    private AlertDialog dialog;
    private String job = "", error = "", notes = "";
    private long checked, cooldown;
    private List<String> models = new ArrayList<>();
    private boolean closed;

    OpenRouterBridge(Activity activity, InterfaceLanguage lang) {
        this.activity = activity;
        this.lang = lang;
        vault = new OpenRouterVault(activity);
    }

    @JavascriptInterface public synchronized String status(boolean includeNotes) {
        try {
            return new JSONObject().put("connected", vault.present()).put("models", new JSONArray(models))
                .put("checked", checked).put("job", job).put("busy", active != null)
                .put("error", error).put("notes", includeNotes ? notes : "").put("retry", Math.max(0, cooldown - SystemClock.elapsedRealtime())).toString();
        } catch (JSONException e) { return "{}"; }
    }

    private synchronized OpenRouterHttp begin(String id, long timeout) {
        if (closed || active != null) return null;
        notes = error = "";
        job = id;
        OpenRouterHttp task = active = new OpenRouterHttp();
        ui.postDelayed(() -> stop(task, "timeout"), timeout);
        return task;
    }

    private synchronized void stop(OpenRouterHttp task, String reason) {
        if (active != task || task == null) return;
        task.cancel();
        active = null;
        error = reason;
        if ("http429".equals(reason)) cooldown = SystemClock.elapsedRealtime() + 60000;
        AlertDialog current = dialog;
        dialog = null;
        if (current != null) activity.runOnUiThread(current::dismiss);
    }

    @JavascriptInterface public synchronized void cancel() { stop(active, "cancelled"); }

    @JavascriptInterface public void keys() {
        ui.post(() -> {
            if (!activity.isDestroyed()) {
                try { open("https://openrouter.ai/settings/keys"); }
                catch (RuntimeException ignored) { android.widget.Toast.makeText(activity, lang.text("Нет браузера", "No browser available", "No hay navegador disponible"), 0).show(); }
            }
        });
    }

    private void open(String url) {
        activity.startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)).addCategory(Intent.CATEGORY_BROWSABLE));
    }

    @JavascriptInterface public synchronized void connect(boolean oauth) {
        if (vault.present()) return;
        OpenRouterHttp task = begin("login", 600000);
        if (task == null) return;
        ui.post(() -> prompt(task, oauth));
    }

    private synchronized void prompt(OpenRouterHttp task, boolean oauth) {
        if (active != task || closed) return;
        try {
            OpenRouterProtocol.Login login = oauth ? new OpenRouterProtocol.Login(SystemClock.elapsedRealtime(),
                bytes -> Base64.encodeToString(bytes, Base64.NO_WRAP | Base64.NO_PADDING | Base64.URL_SAFE)) : null;
            EditText field = new EditText(activity);
            field.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD);
            field.setSingleLine(true);
            field.setSaveEnabled(false);
            if (Build.VERSION.SDK_INT >= 26) field.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO);
            dialog = new AlertDialog.Builder(activity).setTitle("OpenRouter")
                .setMessage(oauth ? lang.text("Вставь одноразовый код из браузера в течение 10 минут. Пароль здесь не нужен.", "Paste the one-time browser code within 10 minutes. You do not need a password here.", "Pega el código de un solo uso del navegador en 10 minutos. Aquí no necesitas contraseña.")
                    : lang.text("Вставь личный API-ключ OpenRouter. Он будет зашифрован на устройстве.", "Paste your OpenRouter API key. It will be encrypted on this device.", "Pega tu clave API de OpenRouter. Se cifrará en este dispositivo."))
                .setView(field)
                .setPositiveButton(lang.text("Подключить", "Connect", "Conectar"), (d, which) -> {
                    String input = field.getText().toString().trim();
                    field.setText("");
                    verify(task, login, input);
                })
                .setNegativeButton(lang.text("Отмена", "Cancel", "Cancelar"), (d, which) -> stop(task, "cancelled"))
                .setOnCancelListener(d -> stop(task, "cancelled")).create();
            dialog.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
            dialog.show();
            if (login != null) open(login.url);
        } catch (Exception e) { stop(task, "login"); }
    }

    private interface Work { void run() throws Exception; }
    private synchronized void submit(OpenRouterHttp task, Work work) {
        if (task == null || active != task) return;
        worker.execute(() -> {
            String failure = "";
            try { work.run(); }
            catch (OpenRouterProtocol.Failure e) { failure = e.getMessage(); }
            catch (java.net.SocketTimeoutException e) { failure = "timeout"; }
            catch (java.io.IOException e) { failure = "network"; }
            catch (JSONException e) { failure = "format"; }
            catch (Exception e) { failure = "vault"; }
            finally { stop(task, failure); }
        });
    }

    private synchronized void verify(OpenRouterHttp task, OpenRouterProtocol.Login login, String value) {
        if (task == null || task != active) return;
        dialog = null;
        ui.postDelayed(() -> stop(task, "timeout"), 90000);
        submit(task, () -> {
            String key = login != null ? login.exchange(value, SystemClock.elapsedRealtime(), task)
                : value == null ? vault.read() : value;
            if (!key.matches("sk-or-[a-zA-Z0-9._-]{12,500}")) throw new OpenRouterProtocol.Failure("login");
            task.send("/key", key, null).getJSONObject("data");
            List<String> free = OpenRouterProtocol.catalog(task);
            synchronized (this) {
                if (active != task) return;
                if (value != null) vault.save(key);
                models = free;
                checked = System.currentTimeMillis();
            }
        });
    }

    @JavascriptInterface public synchronized void check() {
        if (!vault.present() || active != null || cooldown > SystemClock.elapsedRealtime()) return;
        models.clear();
        checked = 0;
        verify(begin("check", 90000), null, null);
    }

    @JavascriptInterface public synchronized boolean compose(String id, String model, String prompt, int bpm) {
        if (id == null || !id.matches("[0-9a-f-]{36}") || id.equals(job) || prompt == null ||
            !models.contains(model) || !vault.present() || cooldown > SystemClock.elapsedRealtime()) return false;
        OpenRouterHttp task = begin(id, 90000);
        if (task == null) return false;
        submit(task, () -> {
            String result = OpenRouterProtocol.compose(task, vault.read(), model, prompt, bpm);
            synchronized (this) { if (active == task) notes = result; }
        });
        return true;
    }

    @JavascriptInterface public synchronized void disconnect() {
        cancel();
        models.clear();
        checked = 0;
        OpenRouterHttp task = begin("remove", 15000);
        submit(task, vault::clear);
    }

    synchronized void close() {
        closed = true;
        cancel();
        ui.removeCallbacksAndMessages(null);
        worker.shutdownNow();
    }
}
