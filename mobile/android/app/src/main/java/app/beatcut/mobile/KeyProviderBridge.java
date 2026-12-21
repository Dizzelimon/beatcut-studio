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
import android.view.View;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.widget.CheckBox;
import android.widget.EditText;
import android.widget.LinearLayout;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Implements RouterBridge for a personal key. Each instance owns its key, probe, job and cooldown. */
final class KeyProviderBridge {
    private final Activity activity;
    private final KeyProvider provider;
    private final OpenRouterVault vault;
    private final Handler ui = new Handler(Looper.getMainLooper());
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private OpenRouterHttp active;
    private AlertDialog dialog;
    private String job = "", error = "", notes = "";
    private long checked, cooldown;
    private boolean closed;

    KeyProviderBridge(Activity activity, KeyProvider provider) {
        this.activity = activity;
        this.provider = provider;
        vault = new OpenRouterVault(activity, "beatcut." + provider.name + ".v1");
    }

    @JavascriptInterface public synchronized String status(boolean includeNotes) {
        try {
            JSONArray models = new JSONArray();
            if (checked != 0 && vault.present()) models.put(provider.model);
            return new JSONObject().put("connected", vault.present()).put("models", models)
                .put("checked", checked).put("job", job).put("busy", active != null)
                .put("error", error).put("notes", includeNotes ? notes : "")
                .put("retry", Math.max(0, cooldown - SystemClock.elapsedRealtime())).toString();
        } catch (JSONException e) { return "{}"; }
    }

    @JavascriptInterface public void keys() { open(provider.keys); }
    @JavascriptInterface public void billing() { open(provider.billing); }
    private void open(String url) {
        ui.post(() -> {
            if (activity.isDestroyed()) return;
            try { activity.startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)).addCategory(Intent.CATEGORY_BROWSABLE)); }
            catch (RuntimeException e) { android.widget.Toast.makeText(activity, "Нет браузера", 0).show(); }
        });
    }

    private synchronized OpenRouterHttp start(String id) {
        if (closed || active != null || (id.equals(job) && id.length() == 36) ||
            (!"remove".equals(id) && cooldown > SystemClock.elapsedRealtime())) return null;
        notes = error = "";
        job = id;
        OpenRouterHttp task = active = new OpenRouterHttp();
        ui.postDelayed(() -> finish(task, "timeout"), 90000);
        return task;
    }

    private synchronized void finish(OpenRouterHttp task, String reason) {
        if (task == null || task != active) return;
        task.cancel();
        active = null;
        error = reason;
        if ("http429".equals(reason)) cooldown = SystemClock.elapsedRealtime() + 60000;
        if ("http401".equals(reason) || "http402".equals(reason) || "http403".equals(reason)
            || "http404".equals(reason) || "tools".equals(reason)) checked = 0;
        AlertDialog current = dialog;
        dialog = null;
        if (current != null) activity.runOnUiThread(current::dismiss);
    }

    @JavascriptInterface public synchronized void cancel() { finish(active, "cancelled"); }

    private interface Work { void run() throws Exception; }
    private synchronized void submit(OpenRouterHttp task, Work work) {
        if (task == null || task != active) return;
        worker.execute(() -> {
            String failure = "";
            try { work.run(); }
            catch (OpenRouterProtocol.Failure e) { failure = e.getMessage(); }
            catch (java.net.SocketTimeoutException e) { failure = "timeout"; }
            catch (java.io.IOException e) { failure = "network"; }
            catch (JSONException e) { failure = "format"; }
            catch (Exception e) { failure = "vault"; }
            finally { finish(task, failure); }
        });
    }

    @JavascriptInterface public synchronized void connect(boolean oauth) {
        if (!oauth && !vault.present()) request("login", true, null, 0);
    }
    @JavascriptInterface public synchronized void check() {
        if (vault.present()) request("check", false, null, 0);
    }
    @JavascriptInterface public synchronized boolean compose(String id, String model, String prompt, int bpm) {
        if (id == null || !id.matches("[0-9a-f-]{36}") || !provider.model.equals(model) ||
            checked == 0 || !vault.present() || prompt == null || prompt.length() > 1200 || prompt.trim().isEmpty()
            || bpm < 60 || bpm > 200) return false;
        return request(id, false, prompt, bpm);
    }

    private boolean request(String id, boolean entering, String prompt, int bpm) {
        OpenRouterHttp task = start(id);
        if (task == null) return false;
        if (prompt == null) checked = 0;
        ui.post(() -> confirm(task, entering, prompt, bpm));
        return true;
    }

    // Only the native dialog can authorize one network call. Never remember the plan across requests.
    private synchronized void confirm(OpenRouterHttp task, boolean entering, String prompt, int bpm) {
        if (active != task || closed) return;
        EditText field = new EditText(activity);
        field.setHint("API key");
        field.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD);
        field.setSingleLine(true);
        field.setSaveEnabled(false);
        if (Build.VERSION.SDK_INT >= 26) field.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO);
        CheckBox free = new CheckBox(activity);
        free.setText("Проверил в консоли · тариф Free");
        free.setSaveEnabled(false);
        LinearLayout form = new LinearLayout(activity);
        form.setOrientation(LinearLayout.VERTICAL);
        if (entering) form.addView(field);
        form.addView(free);
        String action = prompt == null ? "Проверка вызова инструмента" : "Создание MIDI";
        AlertDialog.Builder builder = new AlertDialog.Builder(activity).setTitle(provider.name + " · Только бесплатно")
            .setMessage(provider.model + "\n" + action + " расходует квоту (1 запрос).\n"
                + "Приложение не видит тариф. Подтверди, что в консоли для этого ключа указан Free без оплаты. "
                + "На платном тарифе возможны списания. Если не уверен, нажми «Отмена».")
            .setView(form)
            .setPositiveButton("Отправить", (d, which) -> {
                boolean confirmed = free.isChecked();
                String input = entering ? field.getText().toString().trim() : null;
                field.setText("");
                submit(task, () -> {
                    String key = entering ? input : vault.read();
                    if (!provider.acceptsKey(key)) throw new OpenRouterProtocol.Failure("login");
                    KeyProvider.Post post = body -> task.post(provider, key, body);
                    if (prompt == null) {
                        provider.probe(post, confirmed);
                        synchronized (this) {
                            if (active != task) return;
                            if (entering) vault.save(key);
                            checked = System.currentTimeMillis();
                        }
                    } else {
                        String result = provider.compose(post, confirmed, provider.model, prompt, bpm);
                        synchronized (this) { if (active == task) notes = result; }
                    }
                });
            })
            .setNegativeButton("Отмена", (d, which) -> finish(task, "cancelled"))
            .setOnCancelListener(d -> finish(task, "cancelled"));
        dialog = builder.create();
        dialog.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        dialog.show();
        View send = dialog.getButton(AlertDialog.BUTTON_POSITIVE);
        send.setEnabled(false);
        free.setOnCheckedChangeListener((button, checkedNow) -> send.setEnabled(checkedNow));
    }

    @JavascriptInterface public synchronized void disconnect() {
        if (active != null) return;
        checked = 0;
        submit(start("remove"), vault::clear);
    }

    synchronized void close() {
        closed = true;
        cancel();
        ui.removeCallbacksAndMessages(null);
        worker.shutdownNow();
    }
}
