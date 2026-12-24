package com.imhotep.app;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.*;
import android.content.*;
import android.content.pm.PackageManager;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.*;
import android.view.*;
import android.webkit.*;
import android.widget.*;
import org.json.JSONObject;
import java.util.ArrayList;

public final class SupportCallActivity extends Activity {
    static final int REQ_MEDIA_PERMS = 301;

    private String sessionId;
    private String adminName;
    private String mediaType;
    private boolean accepted = false;
    private WebView webView;
    private LinearLayout root;
    private Typeface pop;

    private final BroadcastReceiver endReceiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            cleanupAndFinish(false);
        }
    };

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        pop = Typeface.createFromAsset(getAssets(), "Poppins-Regular.ttf");

        sessionId = getIntent().getStringExtra("session_id");
        adminName = getIntent().getStringExtra("admin_name");
        mediaType = getIntent().getStringExtra("media_type");
        if (sessionId == null || sessionId.isEmpty()) {
            finish();
            return;
        }
        if (adminName == null) adminName = "Office Admin";
        if (mediaType == null) mediaType = "both";

        getSystemService(NotificationManager.class).cancel(202);
        if (Build.VERSION.SDK_INT >= 33) {
            registerReceiver(endReceiver, new IntentFilter("com.imhotep.app.SUPPORT_ENDED"), Context.RECEIVER_NOT_EXPORTED);
        } else {
            registerReceiver(endReceiver, new IntentFilter("com.imhotep.app.SUPPORT_ENDED"));
        }

        root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(0xFF07394F);
        root.setPadding(dp(20), dp(28), dp(20), dp(24));
        setContentView(root);

        if (sessionId.equals(SupportForegroundService.activeSessionId)) {
            startAcceptedStream();
        } else {
            renderIncomingPrompt();
        }
    }

    private int dp(int v) {
        return Math.round(v * getResources().getDisplayMetrics().density);
    }

    private GradientDrawable pill(int color) {
        GradientDrawable g = new GradientDrawable();
        g.setColor(color);
        g.setCornerRadius(dp(12));
        return g;
    }

    private void renderIncomingPrompt() {
        root.removeAllViews();

        TextView title = new TextView(this);
        title.setText("Incoming Live Support Request");
        title.setTextSize(22);
        title.setTextColor(0xFFFFFFFF);
        title.setTypeface(pop, Typeface.BOLD);
        root.addView(title);

        TextView sub = new TextView(this);
        sub.setText("\nFrom: " + adminName + "\nRequested: " + ("audio".equals(mediaType) ? "Live Audio Only" : "Live Video & Audio") +
            "\n\n• Camera & microphone will turn on ONLY if you tap Accept." +
            "\n• Android privacy indicator will remain visible." +
            "\n• No audio or video is recorded or stored.");
        sub.setTextSize(14);
        sub.setTextColor(0xFFD7E9EE);
        sub.setTypeface(pop);
        root.addView(sub);

        Button acceptBtn = new Button(this);
        acceptBtn.setText("Accept & Start Live Support");
        acceptBtn.setAllCaps(false);
        acceptBtn.setTextColor(0xFF04281B);
        acceptBtn.setBackground(pill(0xFF00AC70));
        acceptBtn.setTypeface(pop, Typeface.BOLD);
        LinearLayout.LayoutParams lp1 = new LinearLayout.LayoutParams(-1, dp(50));
        lp1.topMargin = dp(28);
        acceptBtn.setOnClickListener(v -> onUserTappedAccept());
        root.addView(acceptBtn, lp1);

        Button rejectBtn = new Button(this);
        rejectBtn.setText("Reject");
        rejectBtn.setAllCaps(false);
        rejectBtn.setTextColor(0xFFFFFFFF);
        rejectBtn.setBackground(pill(0xFFBE123C));
        rejectBtn.setTypeface(pop, Typeface.BOLD);
        LinearLayout.LayoutParams lp2 = new LinearLayout.LayoutParams(-1, dp(50));
        lp2.topMargin = dp(12);
        rejectBtn.setOnClickListener(v -> onUserTappedReject());
        root.addView(rejectBtn, lp2);
    }

    private void onUserTappedReject() {
        try {
            ApiClient.request(this, "POST", "/api/support/" + sessionId + "/respond", new JSONObject().put("action", "reject"), (ok, d, e) -> {});
        } catch (Exception ignored) {}
        finish();
    }

    private void onUserTappedAccept() {
        ArrayList<String> needed = new ArrayList<>();
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            needed.add(Manifest.permission.RECORD_AUDIO);
        }
        if (!"audio".equals(mediaType) && checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
            needed.add(Manifest.permission.CAMERA);
        }
        if (!needed.isEmpty()) {
            requestPermissions(needed.toArray(new String[0]), REQ_MEDIA_PERMS);
            return;
        }
        startAcceptedStream();
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == REQ_MEDIA_PERMS) {
            for (int r : grantResults) {
                if (r != PackageManager.PERMISSION_GRANTED) {
                    Toast.makeText(this, "Camera/Microphone permission denied. Support session rejected.", Toast.LENGTH_LONG).show();
                    onUserTappedReject();
                    return;
                }
            }
            startAcceptedStream();
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private void startAcceptedStream() {
        accepted = true;
        try {
            ApiClient.request(this, "POST", "/api/support/" + sessionId + "/respond", new JSONObject().put("action", "accept"), (ok, d, e) -> {});
        } catch (Exception ignored) {}

        startForegroundService(new Intent(this, SupportForegroundService.class)
            .setAction(SupportForegroundService.ACTION_MEDIA_ACTIVE)
            .putExtra("session_id", sessionId)
            .putExtra("media_type", mediaType));

        root.removeAllViews();

        Button stopBtn = new Button(this);
        stopBtn.setText("Stop Live Support Session");
        stopBtn.setAllCaps(false);
        stopBtn.setTextColor(0xFFFFFFFF);
        stopBtn.setBackground(pill(0xFFBE123C));
        stopBtn.setTypeface(pop, Typeface.BOLD);
        stopBtn.setOnClickListener(v -> cleanupAndFinish(true));
        root.addView(stopBtn, new LinearLayout.LayoutParams(-1, dp(48)));

        webView = new WebView(this);
        WebSettings ws = webView.getSettings();
        ws.setJavaScriptEnabled(true);
        ws.setMediaPlaybackRequiresUserGesture(false);
        ws.setDomStorageEnabled(true);

        webView.addJavascriptInterface(new Object() {
            @JavascriptInterface
            public void onSessionEnded() {
                runOnUiThread(() -> cleanupAndFinish(false));
            }
        }, "AndroidBridge");

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onPermissionRequest(PermissionRequest request) {
                runOnUiThread(() -> {
                    if (accepted) request.grant(request.getResources());
                    else request.deny();
                });
            }
        });

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageFinished(WebView view, String url) {
                String tok = ApiClient.token(SupportCallActivity.this).replace("'", "");
                String js = "window.startSupportStream('" + tok + "','" + sessionId + "','" + mediaType + "');";
                view.evaluateJavascript(js, null);
            }
        });

        LinearLayout.LayoutParams wlp = new LinearLayout.LayoutParams(-1, 0, 1f);
        wlp.topMargin = dp(12);
        root.addView(webView, wlp);
        webView.loadUrl(ApiClient.baseUrl(this) + "/support-client.html");
    }

    private void cleanupAndFinish(boolean notifyBackend) {
        accepted = false;
        if (webView != null) {
            webView.evaluateJavascript("if(window.stopSupportStream)window.stopSupportStream();", null);
            webView.destroy();
            webView = null;
        }
        if (notifyBackend) {
            startService(new Intent(this, SupportForegroundService.class)
                .setAction(SupportForegroundService.ACTION_MEDIA_STOP)
                .putExtra("session_id", sessionId));
        }
        finish();
    }

    @Override
    protected void onDestroy() {
        try { unregisterReceiver(endReceiver); } catch (Exception ignored) {}
        if (webView != null) {
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }
}
