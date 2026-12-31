package com.imhotep.app;

import android.Manifest;
import android.app.*;
import android.content.*;
import android.content.pm.PackageManager;
import android.graphics.*;
import android.graphics.drawable.*;
import android.location.*;
import android.net.Uri;
import android.os.*;
import android.provider.MediaStore;
import android.provider.Settings;
import android.text.InputType;
import android.view.*;
import android.widget.*;
import org.json.*;
import java.io.ByteArrayOutputStream;
import java.text.SimpleDateFormat;
import java.time.YearMonth;
import java.time.ZoneId;
import java.util.*;

public final class MainActivity extends Activity {
    static final int NAVY = 0xFF07394F;
    static final int BLUE = 0xFF023382;
    static final int GREEN = 0xFF00AC70;
    static final int BG = 0xFFF2F6F8;
    static final int INK = 0xFF132229;
    static final int GRAY = 0xFF5A6D75;
    static final int LINE = 0xFFDCE6EA;

    static final int REQ_LOC = 101;
    static final int REQ_INIT_PERMS = 102;
    static final int REQ_CAM_SELFIE = 201;
    static final int REQ_CAM_VISIT = 202;
    static final int REQ_CAM_DELIVERY = 203;

    Typeface pop;
    LinearLayout rootShell;
    LinearLayout topBar;
    ScrollView scroll;
    LinearLayout body;
    LinearLayout bottomNav;

    String tab = "Home";
    String subForm = ""; // "", "visit"
    boolean visitIncludeOrder = false;
    boolean visitIncludePayment = false;
    YearMonth selectedMonth = YearMonth.now(ZoneId.of("Asia/Kolkata"));

    byte[] pendingSelfieJpeg = null;
    byte[] pendingVisitJpeg = null;
    byte[] pendingDeliveryJpeg = null;
    ImageView visitPreview = null;
    ImageView deliveryPreview = null;
    String prefillCompany = "";
    String prefillStopId = "";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        pop = Typeface.createFromAsset(getAssets(), "Poppins-Regular.ttf");

        if (getWindow() != null) {
            getWindow().setStatusBarColor(NAVY);
        }

        rootShell = new LinearLayout(this);
        rootShell.setOrientation(LinearLayout.VERTICAL);
        rootShell.setBackgroundColor(BG);
        rootShell.setFitsSystemWindows(true);

        topBar = new LinearLayout(this);
        topBar.setOrientation(LinearLayout.HORIZONTAL);
        topBar.setBackgroundColor(0xFFFFFFFF);
        topBar.setGravity(Gravity.CENTER_VERTICAL);
        topBar.setPadding(dp(16), dp(12), dp(16), dp(12));
        topBar.setElevation(dp(3));
        rootShell.addView(topBar, new LinearLayout.LayoutParams(-1, -2));

        scroll = new ScrollView(this);
        scroll.setBackgroundColor(BG);
        scroll.setFillViewport(true);
        body = new LinearLayout(this);
        body.setOrientation(LinearLayout.VERTICAL);
        body.setPadding(dp(16), dp(14), dp(16), dp(20));
        scroll.addView(body, new LinearLayout.LayoutParams(-1, -2));
        rootShell.addView(scroll, new LinearLayout.LayoutParams(-1, 0, 1f));

        bottomNav = new LinearLayout(this);
        bottomNav.setOrientation(LinearLayout.HORIZONTAL);
        bottomNav.setBackgroundColor(0xFFFFFFFF);
        bottomNav.setElevation(dp(8));
        bottomNav.setPadding(dp(8), dp(8), dp(8), dp(10));
        rootShell.addView(bottomNav, new LinearLayout.LayoutParams(-1, -2));

        setContentView(rootShell);

        if (isLoggedIn()) startSupportSignaling();
        render();
    }

    void startSupportSignaling() {
        try {
            startForegroundService(new Intent(this, SupportForegroundService.class).setAction(SupportForegroundService.ACTION_START_SIGNALING));
        } catch (Throwable ignored) {}
    }

    Drawable navIcon(String type, int color) {
        return new Drawable() {
            final Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
            @Override public void draw(Canvas c) {
                Rect b = getBounds();
                float w = b.width(), h = b.height();
                p.setColor(color);
                p.setStyle(Paint.Style.STROKE);
                p.setStrokeWidth(w * 0.085f);
                p.setStrokeCap(Paint.Cap.ROUND);
                p.setStrokeJoin(Paint.Join.ROUND);

                if ("home".equals(type)) {
                    Path path = new Path();
                    path.moveTo(w * 0.14f, h * 0.46f);
                    path.lineTo(w * 0.50f, h * 0.16f);
                    path.lineTo(w * 0.86f, h * 0.46f);
                    path.moveTo(w * 0.24f, h * 0.40f);
                    path.lineTo(w * 0.24f, h * 0.84f);
                    path.lineTo(w * 0.76f, h * 0.84f);
                    path.lineTo(w * 0.76f, h * 0.40f);
                    c.drawPath(path, p);
                } else if ("route".equals(type)) {
                    c.drawCircle(w * 0.50f, h * 0.36f, w * 0.15f, p);
                    Path pin = new Path();
                    pin.moveTo(w * 0.24f, h * 0.38f);
                    pin.cubicTo(w * 0.24f, h * 0.14f, w * 0.76f, h * 0.14f, w * 0.76f, h * 0.38f);
                    pin.cubicTo(w * 0.76f, h * 0.58f, w * 0.50f, h * 0.84f, w * 0.50f, h * 0.84f);
                    pin.cubicTo(w * 0.50f, h * 0.84f, w * 0.24f, h * 0.58f, w * 0.24f, h * 0.38f);
                    c.drawPath(pin, p);
                } else if ("activity".equals(type)) {
                    c.drawRoundRect(new RectF(w * 0.20f, h * 0.16f, w * 0.80f, h * 0.84f), w * 0.10f, w * 0.10f, p);
                    c.drawLine(w * 0.34f, h * 0.38f, w * 0.66f, h * 0.38f, p);
                    c.drawLine(w * 0.34f, h * 0.54f, w * 0.66f, h * 0.54f, p);
                    c.drawLine(w * 0.34f, h * 0.70f, w * 0.54f, h * 0.70f, p);
                } else {
                    c.drawCircle(w * 0.50f, h * 0.34f, w * 0.17f, p);
                    c.drawArc(new RectF(w * 0.20f, h * 0.58f, w * 0.80f, h * 1.02f), 180, 180, false, p);
                }
            }
            @Override public void setAlpha(int a) {}
            @Override public void setColorFilter(ColorFilter cf) {}
            @Override public int getOpacity() { return PixelFormat.TRANSLUCENT; }
        };
    }

    int dp(int v) {
        return Math.round(v * getResources().getDisplayMetrics().density);
    }

    GradientDrawable pill(int color, int radiusDp) {
        GradientDrawable g = new GradientDrawable();
        g.setColor(color);
        g.setCornerRadius(dp(radiusDp));
        return g;
    }

    GradientDrawable cardBg(int color, int radiusDp, int strokeColor) {
        GradientDrawable g = pill(color, radiusDp);
        if (strokeColor != 0) g.setStroke(dp(1), strokeColor);
        return g;
    }

    LinearLayout card() {
        LinearLayout c = new LinearLayout(this);
        c.setOrientation(LinearLayout.VERTICAL);
        c.setBackground(cardBg(0xFFFFFFFF, 16, LINE));
        c.setPadding(dp(18), dp(16), dp(18), dp(18));
        c.setElevation(dp(2));
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(-1, -2);
        lp.bottomMargin = dp(14);
        body.addView(c, lp);
        return c;
    }

    TextView txt(LinearLayout p, String s, int sp, int color, boolean bold) {
        TextView t = new TextView(this);
        t.setText(s);
        t.setTextSize(sp);
        t.setTextColor(color);
        t.setTypeface(pop, bold ? Typeface.BOLD : Typeface.NORMAL);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(-1, -2);
        lp.bottomMargin = dp(4);
        p.addView(t, lp);
        return t;
    }

    TextView badgePill(LinearLayout p, String text, int bg, int fg) {
        TextView b = new TextView(this);
        b.setText(text);
        b.setTextSize(11);
        b.setTextColor(fg);
        b.setTypeface(pop, Typeface.BOLD);
        b.setBackground(pill(bg, 20));
        b.setPadding(dp(10), dp(4), dp(10), dp(4));
        p.addView(b);
        return b;
    }

    EditText input(LinearLayout p, String label, String defVal, int inputType) {
        txt(p, label, 12, NAVY, true);
        EditText e = new EditText(this);
        e.setText(defVal);
        e.setInputType(inputType);
        e.setTextSize(14);
        e.setTextColor(INK);
        e.setHintTextColor(0xFF94A3B8);
        e.setTypeface(pop);
        e.setBackground(cardBg(0xFFF8FBFC, 10, 0xFFC5D5DC));
        e.setPadding(dp(14), dp(12), dp(14), dp(12));
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(-1, -2);
        lp.bottomMargin = dp(12);
        p.addView(e, lp);
        return e;
    }

    Spinner dropdown(LinearLayout p, String label, String[] options) {
        txt(p, label, 12, NAVY, true);
        Spinner sp = new Spinner(this);
        ArrayAdapter<String> ad = new ArrayAdapter<>(this, android.R.layout.simple_spinner_item, options);
        ad.setDropDownViewResource(android.R.layout.simple_spinner_dropdown_item);
        sp.setAdapter(ad);
        sp.setBackground(cardBg(0xFFF8FBFC, 10, 0xFFC5D5DC));
        sp.setPadding(dp(8), dp(6), dp(8), dp(6));
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(-1, dp(46));
        lp.bottomMargin = dp(12);
        p.addView(sp, lp);
        return sp;
    }

    Button btn(LinearLayout p, String label, int bg, int fg, Runnable onClick) {
        Button b = new Button(this);
        b.setText(label);
        b.setAllCaps(false);
        b.setTextSize(14);
        b.setTextColor(fg);
        b.setTypeface(pop, Typeface.BOLD);
        b.setBackground(pill(bg, 12));
        b.setPadding(dp(16), dp(12), dp(16), dp(12));
        b.setStateListAnimator(null);
        b.setOnClickListener(v -> onClick.run());
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(-1, -2);
        lp.topMargin = dp(8);
        p.addView(b, lp);
        return b;
    }

    void toast(String msg) {
        runOnUiThread(() -> Toast.makeText(this, msg, Toast.LENGTH_LONG).show());
    }

    boolean isLoggedIn() {
        return !ApiClient.token(this).isEmpty();
    }

    void render() {
        body.removeAllViews();
        topBar.removeAllViews();
        bottomNav.removeAllViews();

        if (!isLoggedIn()) {
            topBar.setVisibility(View.GONE);
            bottomNav.setVisibility(View.GONE);
            body.setGravity(Gravity.CENTER);
            renderLogin();
            return;
        }

        topBar.setVisibility(View.VISIBLE);
        bottomNav.setVisibility(View.VISIBLE);
        body.setGravity(Gravity.TOP);

        // Top Bar
        ImageView logo = new ImageView(this);
        logo.setImageResource(R.drawable.logo);
        logo.setAdjustViewBounds(true);
        topBar.addView(logo, new LinearLayout.LayoutParams(dp(116), dp(32)));

        View spacer = new View(this);
        topBar.addView(spacer, new LinearLayout.LayoutParams(0, 1, 1f));

        boolean onDuty = TrackingService.running;
        badgePill(topBar, onDuty ? "● ON DUTY" : "○ OFF DUTY", onDuty ? 0xFFE2F7EF : 0xFFE2E8F0, onDuty ? 0xFF065F46 : 0xFF475569);

        // Bottom Navigation with crisp custom-drawn icons
        String[][] tabs = {
            {"Home", "Home", "home"},
            {"Route", "Route", "route"},
            {"Log", "Activity", "activity"},
            {"Setup", "Profile", "profile"}
        };
        for (int idx = 0; idx < tabs.length; idx++) {
            String key = tabs[idx][0], label = tabs[idx][1], iconType = tabs[idx][2];
            boolean active = key.equals(tab);
            LinearLayout navItem = new LinearLayout(this);
            navItem.setOrientation(LinearLayout.VERTICAL);
            navItem.setGravity(Gravity.CENTER);
            navItem.setBackground(pill(active ? 0xFFE8F3FF : 0x00000000, 14));
            navItem.setPadding(dp(6), dp(7), dp(6), dp(7));
            navItem.setOnClickListener(v -> {
                tab = key;
                subForm = "";
                render();
            });

            ImageView ic = new ImageView(this);
            ic.setImageDrawable(navIcon(iconType, active ? BLUE : 0xFF64748B));
            LinearLayout.LayoutParams icLp = new LinearLayout.LayoutParams(dp(24), dp(24));
            icLp.bottomMargin = dp(3);
            navItem.addView(ic, icLp);

            TextView tv = new TextView(this);
            tv.setText(label);
            tv.setTextSize(11.5f);
            tv.setGravity(Gravity.CENTER);
            tv.setTextColor(active ? BLUE : 0xFF64748B);
            tv.setTypeface(pop, active ? Typeface.BOLD : Typeface.NORMAL);
            navItem.addView(tv);

            LinearLayout.LayoutParams nlp = new LinearLayout.LayoutParams(0, -2, 1f);
            nlp.setMargins(dp(4), 0, dp(4), 0);
            bottomNav.addView(navItem, nlp);
        }

        if (!ApiClient.prefs(this).getBoolean("init_perms_asked", false)) {
            requestInitialPermissions();
        }
        if ("Home".equals(tab)) renderHome();
        else if ("Route".equals(tab)) renderRoute();
        else if ("Log".equals(tab)) renderActivityTab();
        else renderProfile();
    }

    // ---------------- LOGIN ----------------
    void renderLogin() {
        LinearLayout c = new LinearLayout(this);
        c.setOrientation(LinearLayout.VERTICAL);
        c.setBackground(cardBg(0xFFFFFFFF, 20, LINE));
        c.setPadding(dp(24), dp(28), dp(24), dp(26));
        c.setElevation(dp(6));
        LinearLayout.LayoutParams clp = new LinearLayout.LayoutParams(-1, -2);
        clp.setMargins(dp(4), dp(12), dp(4), dp(12));
        body.addView(c, clp);

        ImageView logo = new ImageView(this);
        logo.setImageResource(R.drawable.logo);
        logo.setAdjustViewBounds(true);
        LinearLayout.LayoutParams logoLp = new LinearLayout.LayoutParams(dp(160), dp(44));
        logoLp.gravity = Gravity.CENTER_HORIZONTAL;
        logoLp.bottomMargin = dp(18);
        c.addView(logo, logoLp);

        TextView title = txt(c, "Field Rep Portal", 22, NAVY, true);
        title.setGravity(Gravity.CENTER_HORIZONTAL);
        TextView sub = txt(c, "Sign in with your admin-issued phone & password.", 13, GRAY, false);
        sub.setGravity(Gravity.CENTER_HORIZONTAL);
        ((LinearLayout.LayoutParams) sub.getLayoutParams()).bottomMargin = dp(18);

        EditText idEd = input(c, "Phone or Email", "", InputType.TYPE_CLASS_TEXT);
        idEd.setHint("e.g. 9876543210");
        EditText passEd = input(c, "Password", "", InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD);
        passEd.setHint("Enter password");

        TextView errTv = txt(c, "", 12, 0xFFBE123C, true);
        errTv.setVisibility(View.GONE);

        final Button[] signBtnRef = new Button[1];
        signBtnRef[0] = btn(c, "Sign In", BLUE, 0xFFFFFFFF, () -> {
            String id = idEd.getText().toString().trim();
            String pw = passEd.getText().toString();
            if (id.isEmpty() || pw.isEmpty()) {
                errTv.setText("Please enter your phone/email and password.");
                errTv.setVisibility(View.VISIBLE);
                return;
            }
            errTv.setVisibility(View.GONE);
            signBtnRef[0].setEnabled(false);
            signBtnRef[0].setText("Signing in...");

            try {
                JSONObject bodyObj = new JSONObject().put("identifier", id).put("password", pw);
                ApiClient.request(this, "POST", "/api/auth/login", bodyObj, (ok, data, err) -> runOnUiThread(() -> {
                    signBtnRef[0].setEnabled(true);
                    signBtnRef[0].setText("Sign In");
                    if (!ok) {
                        errTv.setText(err != null ? err : "Login failed. Try again.");
                        errTv.setVisibility(View.VISIBLE);
                        return;
                    }
                    JSONObject user = data.optJSONObject("user");
                    ApiClient.prefs(this).edit()
                        .putString("token", data.optString("token"))
                        .putString("user_name", user != null ? user.optString("name") : "Rep")
                        .putString("user_phone", user != null ? user.optString("phone") : "")
                        .putString("user_territory", user != null ? user.optString("territory") : "")
                        .apply();
                    startSupportSignaling();
                    render();
                }));
            } catch (Exception ex) {
                signBtnRef[0].setEnabled(true);
                signBtnRef[0].setText("Sign In");
                errTv.setText(ex.getMessage());
                errTv.setVisibility(View.VISIBLE);
            }
        });
    }

    // ---------------- HOME (HERO DUTY CARD + TARGET + QUICK ACTIONS) ----------------
    void renderHome() {
        String name = ApiClient.prefs(this).getString("user_name", "Field Rep");
        String territory = ApiClient.prefs(this).getString("user_territory", "");

        // 1. Hero Duty Card
        LinearLayout hero = new LinearLayout(this);
        hero.setOrientation(LinearLayout.VERTICAL);
        GradientDrawable heroBg = new GradientDrawable(GradientDrawable.Orientation.TL_BR, new int[]{NAVY, BLUE});
        heroBg.setCornerRadius(dp(18));
        hero.setBackground(heroBg);
        hero.setPadding(dp(20), dp(18), dp(20), dp(20));
        hero.setElevation(dp(4));
        LinearLayout.LayoutParams hlp = new LinearLayout.LayoutParams(-1, -2);
        hlp.bottomMargin = dp(14);
        body.addView(hero, hlp);

        txt(hero, "Hello, " + name, 21, 0xFFFFFFFF, true);
        if (!territory.isEmpty()) {
            txt(hero, "Territory · " + territory, 12, 0xFF9AF0CE, true);
        }

        View divider = new View(this);
        divider.setBackgroundColor(0x28FFFFFF);
        LinearLayout.LayoutParams dlp = new LinearLayout.LayoutParams(-1, dp(1));
        dlp.setMargins(0, dp(10), 0, dp(12));
        hero.addView(divider, dlp);

        if (!TrackingService.running) {
            txt(hero, "Daily Attendance", 14, 0xFFFFFFFF, true);
            txt(hero, "Take a live selfie to mark your attendance and start duty.", 12, 0xFFD7E9EE, false);

            if (pendingSelfieJpeg != null) {
                ImageView iv = new ImageView(this);
                iv.setImageBitmap(BitmapFactory.decodeByteArray(pendingSelfieJpeg, 0, pendingSelfieJpeg.length));
                iv.setScaleType(ImageView.ScaleType.CENTER_CROP);
                LinearLayout.LayoutParams ilp = new LinearLayout.LayoutParams(dp(92), dp(92));
                ilp.topMargin = dp(8);
                ilp.bottomMargin = dp(4);
                hero.addView(iv, ilp);
            }

            LinearLayout btnRow = new LinearLayout(this);
            btnRow.setOrientation(LinearLayout.HORIZONTAL);
            btnRow.setPadding(0, dp(8), 0, 0);

            Button camBtn = new Button(this);
            camBtn.setText(pendingSelfieJpeg == null ? "Take Selfie" : "Retake");
            camBtn.setAllCaps(false);
            camBtn.setTextSize(13);
            camBtn.setTextColor(0xFFFFFFFF);
            camBtn.setTypeface(pop, Typeface.BOLD);
            camBtn.setBackground(pill(0x33FFFFFF, 12));
            camBtn.setStateListAnimator(null);
            camBtn.setOnClickListener(v -> openCamera(REQ_CAM_SELFIE));
            LinearLayout.LayoutParams cbp = new LinearLayout.LayoutParams(0, dp(46), 1f);
            cbp.rightMargin = dp(6);
            btnRow.addView(camBtn, cbp);

            Button inBtn = new Button(this);
            inBtn.setText("Check In & Start");
            inBtn.setAllCaps(false);
            inBtn.setTextSize(13);
            inBtn.setTextColor(0xFF04281B);
            inBtn.setTypeface(pop, Typeface.BOLD);
            inBtn.setBackground(pill(GREEN, 12));
            inBtn.setStateListAnimator(null);
            inBtn.setOnClickListener(v -> doCheckIn());
            LinearLayout.LayoutParams ibp = new LinearLayout.LayoutParams(0, dp(46), 1.35f);
            ibp.leftMargin = dp(6);
            btnRow.addView(inBtn, ibp);

            hero.addView(btnRow);
        } else {
            txt(hero, "● Duty Active", 15, 0xFF9AF0CE, true);
            long ciMs = ApiClient.prefs(this).getLong("check_in_at", 0);
            if (ciMs > 0) {
                txt(hero, "Checked in at: " + fmtTimeIST(ciMs), 13, 0xFFFFFFFF, true);
            }
            txt(hero, "Your shift is active with Imhotep Office.", 12, 0xFFD7E9EE, false);
            btn(hero, "Check Out (End Duty)", 0xFFFFE4E6, 0xFFBE123C, this::doCheckOut);
        }

        // 2. Monthly Target Card with Progress Bar
        LinearLayout tCard = card();
        LinearLayout tHead = new LinearLayout(this);
        tHead.setOrientation(LinearLayout.HORIZONTAL);
        tHead.setGravity(Gravity.CENTER_VERTICAL);
        TextView tTitle = new TextView(this);
        tTitle.setText("Monthly Sales Target");
        tTitle.setTextSize(16);
        tTitle.setTextColor(NAVY);
        tTitle.setTypeface(pop, Typeface.BOLD);
        tHead.addView(tTitle, new LinearLayout.LayoutParams(0, -2, 1f));
        TextView pctBadge = badgePill(tHead, "...", 0xFFDBEAFE, BLUE);
        tCard.addView(tHead);

        TextView remBig = txt(tCard, "Loading target...", 22, NAVY, true);
        ((LinearLayout.LayoutParams) remBig.getLayoutParams()).topMargin = dp(6);

        ProgressBar pb = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        pb.setMax(100);
        pb.setProgress(0);
        LinearLayout.LayoutParams pblp = new LinearLayout.LayoutParams(-1, dp(10));
        pblp.topMargin = dp(6);
        pblp.bottomMargin = dp(10);
        tCard.addView(pb, pblp);

        TextView statsLine = txt(tCard, "Target: —  ·  Completed: —  ·  Orders: —", 12, GRAY, false);

        ApiClient.request(this, "GET", "/api/targets", null, (ok, data, err) -> runOnUiThread(() -> {
            if (!ok || data == null) {
                remBig.setText("Target unavailable");
                statsLine.setText(err != null ? err : "Pull to refresh");
                return;
            }
            JSONArray arr = data.optJSONArray("targets");
            if (arr != null && arr.length() > 0) {
                JSONObject t = arr.optJSONObject(0);
                double tgt = t.optDouble("target_amount");
                double ach = t.optDouble("achieved_amount");
                double rem = t.optDouble("remaining_amount");
                double pct = t.optDouble("completion_pct");
                int ordersCnt = t.optInt("orders_count");

                pctBadge.setText(pct + "% Done");
                remBig.setText("₹" + Math.round(rem) + " Remaining");
                pb.setProgress((int) Math.round(pct));
                statsLine.setText("Target: ₹" + Math.round(tgt) + "  ·  Achieved: ₹" + Math.round(ach) + "  ·  " + ordersCnt + " Orders");
            } else {
                pctBadge.setText("No Target");
                remBig.setText("No target assigned");
                statsLine.setText("Ask your admin to set a monthly target.");
            }
        }));

        // 3. Today's Summary (Visits, Orders, Payments, Deliveries)
        txt(body, "Today's Summary", 15, NAVY, true);
        LinearLayout sRow1 = new LinearLayout(this);
        sRow1.setOrientation(LinearLayout.HORIZONTAL);
        TextView[] kpiVisit = statTile(sRow1, "Visits Today", "—", "Store visits", BLUE, true, () -> { tab = "Log"; subForm = "visit"; visitIncludeOrder = false; visitIncludePayment = false; render(); });
        TextView[] kpiOrder = statTile(sRow1, "Orders Today", "—", "0 Orders", GREEN, false, () -> { tab = "Log"; subForm = "visit"; visitIncludeOrder = true; visitIncludePayment = false; render(); });
        body.addView(sRow1);

        LinearLayout sRow2 = new LinearLayout(this);
        sRow2.setOrientation(LinearLayout.HORIZONTAL);
        TextView[] kpiPay = statTile(sRow2, "Payments Today", "—", "0 Collected", 0xFFB45309, true, () -> { tab = "Log"; subForm = "visit"; visitIncludeOrder = false; visitIncludePayment = true; render(); });
        TextView[] kpiDel = statTile(sRow2, "Deliveries Today", "—", "Out-of-beat", 0xFF0F766E, false, () -> { tab = "Log"; subForm = "delivery"; render(); });
        body.addView(sRow2);

        ApiClient.request(this, "GET", "/api/rep/today-summary", null, (ok, data, err) -> runOnUiThread(() -> {
            if (!ok || data == null) return;
            JSONObject s = data.optJSONObject("summary");
            if (s == null) return;
            int vc = s.optInt("visits_count");
            int oc = s.optInt("orders_count");
            double oa = s.optDouble("orders_amount");
            int pc = s.optInt("payments_count");
            double pa = s.optDouble("payments_amount");
            int dc = s.optInt("deliveries_count");

            kpiVisit[0].setText(String.valueOf(vc));
            kpiVisit[1].setText(vc == 1 ? "1 Visit logged" : vc + " Visits logged");
            kpiOrder[0].setText("₹" + Math.round(oa));
            kpiOrder[1].setText(oc == 1 ? "1 Order booked" : oc + " Orders booked");
            kpiPay[0].setText("₹" + Math.round(pa));
            kpiPay[1].setText(pc == 1 ? "1 Payment" : pc + " Payments");
            kpiDel[0].setText(String.valueOf(dc));
            kpiDel[1].setText(dc == 1 ? "1 Delivery" : dc + " Deliveries");
        }));

        // 4. Quick Actions (2 clean actions)
        txt(body, "Quick Actions", 15, NAVY, true);
        LinearLayout r1 = new LinearLayout(this);
        r1.setOrientation(LinearLayout.HORIZONTAL);
        r1.addView(quickTile("Log Visit", "Visit, order & payment", BLUE, () -> { tab = "Log"; subForm = "visit"; visitIncludeOrder = false; visitIncludePayment = false; render(); }), tileLp(true));
        r1.addView(quickTile("Order Delivery", "Out-of-beat delivery", 0xFF0F766E, () -> { tab = "Log"; subForm = "delivery"; render(); }), tileLp(false));
        body.addView(r1);
    }

    TextView[] statTile(LinearLayout parent, String label, String bigVal, String sub, int accent, boolean left, Runnable onClick) {
        LinearLayout tile = new LinearLayout(this);
        tile.setOrientation(LinearLayout.VERTICAL);
        tile.setBackground(cardBg(0xFFFFFFFF, 14, LINE));
        tile.setPadding(dp(14), dp(12), dp(14), dp(12));
        tile.setElevation(dp(2));
        tile.setOnClickListener(v -> onClick.run());

        TextView lTv = new TextView(this);
        lTv.setText(label);
        lTv.setTextSize(12);
        lTv.setTextColor(GRAY);
        lTv.setTypeface(pop, Typeface.BOLD);
        tile.addView(lTv);

        TextView vTv = new TextView(this);
        vTv.setText(bigVal);
        vTv.setTextSize(20);
        vTv.setTextColor(accent);
        vTv.setTypeface(pop, Typeface.BOLD);
        LinearLayout.LayoutParams vlp = new LinearLayout.LayoutParams(-1, -2);
        vlp.topMargin = dp(2);
        tile.addView(vTv, vlp);

        TextView sTv = new TextView(this);
        sTv.setText(sub);
        sTv.setTextSize(11);
        sTv.setTextColor(GRAY);
        sTv.setTypeface(pop);
        tile.addView(sTv);

        parent.addView(tile, tileLp(left));
        return new TextView[]{vTv, sTv};
    }

    LinearLayout.LayoutParams tileLp(boolean left) {
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(0, -2, 1f);
        lp.bottomMargin = dp(10);
        if (left) lp.rightMargin = dp(6);
        else lp.leftMargin = dp(6);
        return lp;
    }

    LinearLayout quickTile(String title, String sub, int accent, Runnable onClick) {
        LinearLayout tile = new LinearLayout(this);
        tile.setOrientation(LinearLayout.VERTICAL);
        tile.setBackground(cardBg(0xFFFFFFFF, 14, LINE));
        tile.setPadding(dp(14), dp(14), dp(14), dp(14));
        tile.setElevation(dp(2));
        tile.setOnClickListener(v -> onClick.run());

        View dot = new View(this);
        dot.setBackground(pill(accent, 6));
        LinearLayout.LayoutParams dlp = new LinearLayout.LayoutParams(dp(28), dp(6));
        dlp.bottomMargin = dp(10);
        tile.addView(dot, dlp);

        txt(tile, title, 14, NAVY, true);
        txt(tile, sub, 11, GRAY, false);
        return tile;
    }

    void requestInitialPermissions() {
        ApiClient.prefs(this).edit().putBoolean("init_perms_asked", true).apply();
        ArrayList<String> reqs = new ArrayList<>();
        if (checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) reqs.add(Manifest.permission.CAMERA);
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) reqs.add(Manifest.permission.RECORD_AUDIO);
        if (checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED) reqs.add(Manifest.permission.ACCESS_FINE_LOCATION);
        if (checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) != PackageManager.PERMISSION_GRANTED) reqs.add(Manifest.permission.ACCESS_COARSE_LOCATION);
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) reqs.add(Manifest.permission.POST_NOTIFICATIONS);
        if (!reqs.isEmpty()) {
            requestPermissions(reqs.toArray(new String[0]), REQ_INIT_PERMS);
        }
    }

    // ---------------- CAMERA & PERMISSIONS ----------------
    void openCamera(int reqCode) {
        if (checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{Manifest.permission.CAMERA}, reqCode);
            return;
        }
        try {
            Intent intent = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
            if (reqCode == REQ_CAM_SELFIE) {
                intent.putExtra("android.intent.extras.CAMERA_FACING", 1);
                intent.putExtra("android.intent.extra.USE_FRONT_CAMERA", true);
            }
            startActivityForResult(intent, reqCode);
        } catch (Throwable ex) {
            toast("Camera error: " + ex.getMessage());
        }
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == REQ_CAM_SELFIE || requestCode == REQ_CAM_VISIT) {
            if (grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED) {
                openCamera(requestCode);
            } else if (!shouldShowRequestPermissionRationale(Manifest.permission.CAMERA)) {
                showSettingsDialog("Camera Permission Required", "Please enable Camera permission in App Settings to take selfies and store photos.");
            } else {
                toast("Camera permission is required.");
            }
        } else if (requestCode == REQ_LOC) {
            boolean hasLoc = checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
                || checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;
            if (hasLoc) {
                doCheckIn();
            } else if (!shouldShowRequestPermissionRationale(Manifest.permission.ACCESS_FINE_LOCATION)) {
                showSettingsDialog("Location Permission Required", "Please enable Location permission in App Settings to Check In and track duty route.");
            } else {
                toast("Location permission is required to Check In.");
            }
        }
    }

    void showSettingsDialog(String title, String message) {
        new AlertDialog.Builder(this)
            .setTitle(title)
            .setMessage(message)
            .setPositiveButton("Open Settings", (d, w) -> {
                Intent i = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                i.setData(Uri.fromParts("package", getPackageName(), null));
                startActivity(i);
            })
            .setNegativeButton("Cancel", null)
            .show();
    }

    @Override
    protected void onActivityResult(int reqCode, int resCode, Intent data) {
        super.onActivityResult(reqCode, resCode, data);
        if (resCode != RESULT_OK || data == null || data.getExtras() == null) return;
        Bitmap bmp = (Bitmap) data.getExtras().get("data");
        if (bmp == null) return;
        ByteArrayOutputStream bos = new ByteArrayOutputStream();
        bmp.compress(Bitmap.CompressFormat.JPEG, 85, bos);
        byte[] bytes = bos.toByteArray();
        if (reqCode == REQ_CAM_SELFIE) {
            pendingSelfieJpeg = bytes;
            render();
        } else if (reqCode == REQ_CAM_VISIT) {
            pendingVisitJpeg = bytes;
            if (visitPreview != null) {
                visitPreview.setImageBitmap(bmp);
                visitPreview.setVisibility(View.VISIBLE);
            }
        } else if (reqCode == REQ_CAM_DELIVERY) {
            pendingDeliveryJpeg = bytes;
            if (deliveryPreview != null) {
                deliveryPreview.setImageBitmap(bmp);
                deliveryPreview.setVisibility(View.VISIBLE);
            }
        }
    }

    Location bestLocation() {
        if (TrackingService.lastLocation != null) return TrackingService.lastLocation;
        try {
            LocationManager lm = getSystemService(LocationManager.class);
            if (lm == null) return null;
            Location best = null;
            for (String p : new String[]{LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER, LocationManager.PASSIVE_PROVIDER}) {
                Location l = lm.getLastKnownLocation(p);
                if (l != null && (best == null || l.getTime() > best.getTime())) best = l;
            }
            return best;
        } catch (Throwable e) {
            return null;
        }
    }

    void doCheckIn() {
        if (pendingSelfieJpeg == null) {
            toast("Please take your selfie first to check in.");
            openCamera(REQ_CAM_SELFIE);
            return;
        }
        boolean hasLoc = checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
            || checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;

        if (!hasLoc) {
            ArrayList<String> reqs = new ArrayList<>();
            reqs.add(Manifest.permission.ACCESS_FINE_LOCATION);
            reqs.add(Manifest.permission.ACCESS_COARSE_LOCATION);
            if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                reqs.add(Manifest.permission.POST_NOTIFICATIONS);
            }
            requestPermissions(reqs.toArray(new String[0]), REQ_LOC);
            return;
        }

        Location loc = bestLocation();
        Map<String, String> fields = new HashMap<>();
        if (loc != null) {
            fields.put("lat", String.valueOf(loc.getLatitude()));
            fields.put("lon", String.valueOf(loc.getLongitude()));
            fields.put("accuracy", String.valueOf(loc.getAccuracy()));
        }
        toast("Checking in...");
        ApiClient.uploadMultipart(this, "/api/attendance/check-in", fields, "selfie", pendingSelfieJpeg, "selfie.jpg", (ok, data, err) -> {
            if (!ok && (data == null || !data.has("attendance_id"))) {
                toast(err != null ? err : "Check-in failed.");
                if (!isLoggedIn()) runOnUiThread(this::render);
                return;
            }
            pendingSelfieJpeg = null;
            JSONObject attObj = data != null ? data.optJSONObject("attendance") : null;
            long ciMs = attObj != null ? attObj.optLong("check_in_at", System.currentTimeMillis()) : System.currentTimeMillis();
            ApiClient.prefs(this).edit().putLong("check_in_at", ciMs).apply();
            try {
                startForegroundService(new Intent(this, TrackingService.class));
            } catch (Throwable ignored) {}
            toast(ok ? "Checked in! Duty started." : "Resumed active duty shift.");
            runOnUiThread(this::render);
        });
    }

    void doCheckOut() {
        Location loc = bestLocation();
        try {
            JSONObject bodyObj = new JSONObject();
            if (loc != null) {
                bodyObj.put("lat", loc.getLatitude()).put("lon", loc.getLongitude());
            }
            ApiClient.request(this, "POST", "/api/attendance/check-out", bodyObj, (ok, data, err) -> {
                try { stopService(new Intent(this, TrackingService.class)); } catch (Throwable ignored) {}
                ApiClient.prefs(this).edit().remove("active_route_plan_id").remove("check_in_at").apply();
                toast(ok ? "Checked out successfully." : (err != null ? err : "Check-out failed."));
                runOnUiThread(this::render);
            });
        } catch (Exception ex) {
            toast(ex.getMessage());
        }
    }

    // ---------------- ROUTE (DAY-WISE) ----------------
    void renderRoute() {
        LinearLayout header = new LinearLayout(this);
        header.setOrientation(LinearLayout.VERTICAL);
        GradientDrawable hbg = new GradientDrawable(GradientDrawable.Orientation.TL_BR, new int[]{NAVY, BLUE});
        hbg.setCornerRadius(dp(18));
        header.setBackground(hbg);
        header.setPadding(dp(20), dp(18), dp(20), dp(18));
        header.setElevation(dp(4));
        LinearLayout.LayoutParams hlp = new LinearLayout.LayoutParams(-1, -2);
        hlp.bottomMargin = dp(14);
        body.addView(header, hlp);

        txt(header, "Today's Beat Plan", 20, 0xFFFFFFFF, true);
        TextView status = txt(header, "Loading your assigned route...", 13, 0xFFD7E9EE, false);

        ApiClient.request(this, "GET", "/api/routes/my", null, (ok, data, err) -> runOnUiThread(() -> {
            if (!ok || data == null) {
                status.setText("Error: " + err);
                return;
            }
            JSONArray routes = data.optJSONArray("routes");
            if (routes == null || routes.length() == 0) {
                status.setText("No route assigned for today (" + data.optString("date") + ").");
                LinearLayout empty = card();
                txt(empty, "No Beat Plan Yet", 16, NAVY, true);
                txt(empty, "Your admin has not assigned any store stops for today.", 13, GRAY, false);
                return;
            }
            status.setText("Date: " + data.optString("date") + " · " + routes.length() + " Route(s)");
            for (int i = 0; i < routes.length(); i++) {
                JSONObject r = routes.optJSONObject(i);
                LinearLayout rc = card();
                LinearLayout rHead = new LinearLayout(this);
                rHead.setOrientation(LinearLayout.HORIZONTAL);
                rHead.setGravity(Gravity.CENTER_VERTICAL);
                TextView rTitle = new TextView(this);
                rTitle.setText(r.optString("title"));
                rTitle.setTextSize(17);
                rTitle.setTextColor(NAVY);
                rTitle.setTypeface(pop, Typeface.BOLD);
                rHead.addView(rTitle, new LinearLayout.LayoutParams(0, -2, 1f));
                String rSt = r.optString("status", "assigned");
                badgePill(rHead, rSt.replace("_", " ").toUpperCase(), "completed".equals(rSt) ? 0xFFE2F7EF : 0xFFDBEAFE, "completed".equals(rSt) ? 0xFF065F46 : BLUE);
                rc.addView(rHead);

                if (!r.optString("notes").isEmpty()) {
                    TextView nt = txt(rc, r.optString("notes"), 12, GRAY, false);
                    ((LinearLayout.LayoutParams) nt.getLayoutParams()).topMargin = dp(4);
                }

                String routeId = r.optString("id");
                if ("assigned".equals(rSt)) {
                    btn(rc, "Start Beat", GREEN, 0xFF04281B, () -> startBeat(routeId));
                } else if ("in_progress".equals(rSt)) {
                    btn(rc, "End Beat", 0xFFFFE4E6, 0xFFBE123C, () -> endBeat(routeId));
                }

                JSONArray stops = r.optJSONArray("stops");
                if (stops != null && stops.length() > 0) {
                    btn(rc, "Navigate Full Route in Google Maps", BLUE, 0xFFFFFFFF, () -> openRouteInMaps(stops));
                    for (int j = 0; j < stops.length(); j++) {
                        JSONObject s = stops.optJSONObject(j);
                        String st = s.optString("status");
                        boolean visited = "visited".equals(st);

                        LinearLayout stopCard = new LinearLayout(this);
                        stopCard.setOrientation(LinearLayout.VERTICAL);
                        stopCard.setBackground(cardBg(BG, 14, LINE));
                        stopCard.setPadding(dp(14), dp(14), dp(14), dp(14));
                        LinearLayout.LayoutParams slp = new LinearLayout.LayoutParams(-1, -2);
                        slp.topMargin = dp(10);
                        rc.addView(stopCard, slp);

                        LinearLayout topRow = new LinearLayout(this);
                        topRow.setOrientation(LinearLayout.HORIZONTAL);
                        topRow.setGravity(Gravity.CENTER_VERTICAL);

                        TextView seqBadge = new TextView(this);
                        seqBadge.setText(String.valueOf(s.optInt("seq")));
                        seqBadge.setTextSize(13);
                        seqBadge.setTextColor(0xFFFFFFFF);
                        seqBadge.setTypeface(pop, Typeface.BOLD);
                        seqBadge.setGravity(Gravity.CENTER);
                        seqBadge.setBackground(pill(visited ? GREEN : BLUE, 20));
                        LinearLayout.LayoutParams sbp = new LinearLayout.LayoutParams(dp(28), dp(28));
                        sbp.rightMargin = dp(10);
                        topRow.addView(seqBadge, sbp);

                        TextView sName = new TextView(this);
                        sName.setText(s.optString("outlet_name"));
                        sName.setTextSize(15);
                        sName.setTextColor(INK);
                        sName.setTypeface(pop, Typeface.BOLD);
                        topRow.addView(sName, new LinearLayout.LayoutParams(0, -2, 1f));

                        badgePill(topRow, st.toUpperCase(), visited ? 0xFFE2F7EF : 0xFFFEF3C7, visited ? 0xFF065F46 : 0xFFB45309);
                        stopCard.addView(topRow);

                        TextView meta = txt(stopCard, s.optString("outlet_type") + " · " + s.optString("address") + (s.optString("contact_person").isEmpty() ? "" : " · " + s.optString("contact_person")), 12, GRAY, false);
                        ((LinearLayout.LayoutParams) meta.getLayoutParams()).topMargin = dp(6);

                        LinearLayout actRow = new LinearLayout(this);
                        actRow.setOrientation(LinearLayout.HORIZONTAL);
                        actRow.setPadding(0, dp(8), 0, 0);

                        Button navBtn = new Button(this);
                        navBtn.setText("Navigate (Maps)");
                        navBtn.setAllCaps(false);
                        navBtn.setTextSize(12);
                        navBtn.setTextColor(BLUE);
                        navBtn.setTypeface(pop, Typeface.BOLD);
                        navBtn.setBackground(cardBg(0xFFFFFFFF, 10, BLUE));
                        navBtn.setStateListAnimator(null);
                        navBtn.setOnClickListener(v -> openStopInMaps(s));
                        LinearLayout.LayoutParams nbp = new LinearLayout.LayoutParams(0, dp(40), 1f);
                        nbp.rightMargin = dp(6);
                        actRow.addView(navBtn, nbp);

                        if ("pending".equals(st)) {
                            Button visBtn = new Button(this);
                            visBtn.setText("Log Visit");
                            visBtn.setAllCaps(false);
                            visBtn.setTextSize(12);
                            visBtn.setTextColor(0xFF04281B);
                            visBtn.setTypeface(pop, Typeface.BOLD);
                            visBtn.setBackground(pill(GREEN, 10));
                            visBtn.setStateListAnimator(null);
                            visBtn.setOnClickListener(v -> {
                                prefillCompany = s.optString("outlet_name");
                                prefillStopId = s.optString("id");
                                tab = "Log";
                                subForm = "visit";
                                render();
                            });
                            LinearLayout.LayoutParams vbp = new LinearLayout.LayoutParams(0, dp(40), 1f);
                            vbp.leftMargin = dp(6);
                            actRow.addView(visBtn, vbp);
                        }
                        stopCard.addView(actRow);
                    }
                }
            }
        }));
    }

    void startBeat(String routeId) {
        toast("Starting beat...");
        ApiClient.request(this, "POST", "/api/routes/" + routeId + "/start", new JSONObject(), (ok, data, err) -> {
            if (!ok) { toast(err != null ? err : "Could not start beat."); return; }
            ApiClient.prefs(this).edit().putString("active_route_plan_id", routeId).apply();
            TrackingService.sendNow(this);
            toast("Beat started!");
            runOnUiThread(this::render);
        });
    }

    void endBeat(String routeId) {
        toast("Ending beat...");
        ApiClient.request(this, "POST", "/api/routes/" + routeId + "/end", new JSONObject(), (ok, data, err) -> {
            if (!ok) { toast(err != null ? err : "Could not end beat."); return; }
            ApiClient.prefs(this).edit().remove("active_route_plan_id").apply();
            toast("Beat completed and saved!");
            runOnUiThread(this::render);
        });
    }

    String stopQuery(JSONObject s) {
        if (!s.isNull("lat") && !s.isNull("lon")) {
            return s.optDouble("lat") + "," + s.optDouble("lon");
        }
        String q = s.optString("outlet_name") + " " + s.optString("address");
        return Uri.encode(q.trim());
    }

    void openStopInMaps(JSONObject s) {
        try {
            Uri uri = Uri.parse("https://www.google.com/maps/dir/?api=1&destination=" + stopQuery(s) + "&travelmode=driving");
            startActivity(new Intent(Intent.ACTION_VIEW, uri));
        } catch (Throwable ex) {
            toast("Could not open Google Maps: " + ex.getMessage());
        }
    }

    void openRouteInMaps(JSONArray stops) {
        try {
            int n = stops.length();
            String dest = stopQuery(stops.optJSONObject(n - 1));
            StringBuilder url = new StringBuilder("https://www.google.com/maps/dir/?api=1&destination=").append(dest).append("&travelmode=driving");
            if (n > 1) {
                url.append("&waypoints=");
                for (int i = 0; i < n - 1; i++) {
                    if (i > 0) url.append("|");
                    url.append(stopQuery(stops.optJSONObject(i)));
                }
            }
            startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url.toString())));
        } catch (Throwable ex) {
            toast("Could not open Google Maps: " + ex.getMessage());
        }
    }

    // ---------------- ACTIVITY (VISIT / ORDER / PAYMENT) ----------------
    void renderActivityTab() {
        if ("visit".equals(subForm)) { renderVisitForm(); return; }
        if ("delivery".equals(subForm)) { renderDeliveryForm(); return; }

        txt(body, "Field Activity", 20, NAVY, true);
        TextView sub = txt(body, "Open visit form (with Order/Payment toggles) or log an out-of-beat delivery.", 13, GRAY, false);
        ((LinearLayout.LayoutParams) sub.getLayoutParams()).bottomMargin = dp(12);

        activityCard("Log Outlet Visit", "Record person met, store photo & optional order/payment", BLUE, () -> { subForm = "visit"; visitIncludeOrder = false; visitIncludePayment = false; render(); });
        activityCard("Order Delivery (Out-of-Beat)", "Share delivery details when delivering an order outside beat", 0xFF0F766E, () -> { subForm = "delivery"; render(); });
    }

    void activityCard(String title, String desc, int accent, Runnable onClick) {
        LinearLayout c = card();
        c.setOnClickListener(v -> onClick.run());
        LinearLayout row = new LinearLayout(this);
        row.setOrientation(LinearLayout.HORIZONTAL);
        row.setGravity(Gravity.CENTER_VERTICAL);

        View bar = new View(this);
        bar.setBackground(pill(accent, 4));
        LinearLayout.LayoutParams blp = new LinearLayout.LayoutParams(dp(6), dp(42));
        blp.rightMargin = dp(14);
        row.addView(bar, blp);

        LinearLayout info = new LinearLayout(this);
        info.setOrientation(LinearLayout.VERTICAL);
        txt(info, title, 16, NAVY, true);
        txt(info, desc, 12, GRAY, false);
        row.addView(info, new LinearLayout.LayoutParams(0, -2, 1f));

        TextView arrow = new TextView(this);
        arrow.setText("›");
        arrow.setTextSize(26);
        arrow.setTextColor(GRAY);
        row.addView(arrow);

        c.addView(row);
    }

    void renderVisitForm() {
        LinearLayout c = card();
        txt(c, "Log Outlet Visit", 20, NAVY, true);

        EditText comp = input(c, "Company / Store Name", prefillCompany, InputType.TYPE_CLASS_TEXT);
        EditText person = input(c, "Person Met (Name)", "", InputType.TYPE_CLASS_TEXT);
        EditText phone = input(c, "Contact Phone (Optional)", "", InputType.TYPE_CLASS_PHONE);
        Spinner cat = dropdown(c, "Category", new String[]{"Pharmacy", "Hospital", "Distributor", "Clinic", "Other"});
        EditText notes = input(c, "Discussion Notes", "", InputType.TYPE_CLASS_TEXT);
        EditText nextDt = input(c, "Next Visit Date (Optional)", "", InputType.TYPE_NULL);
        nextDt.setHint("Tap to select date from calendar");
        nextDt.setFocusable(false);
        nextDt.setClickable(true);
        nextDt.setCursorVisible(false);
        nextDt.setOnClickListener(v -> {
            Calendar cal = Calendar.getInstance(TimeZone.getTimeZone("Asia/Kolkata"));
            String cur = nextDt.getText().toString().trim();
            if (cur.matches("\\d{4}-\\d{2}-\\d{2}")) {
                try {
                    String[] pts = cur.split("-");
                    cal.set(Integer.parseInt(pts[0]), Integer.parseInt(pts[1]) - 1, Integer.parseInt(pts[2]));
                } catch (Exception ignored) {}
            }
            DatePickerDialog dpd = new DatePickerDialog(
                this,
                (view, y, m, d) -> nextDt.setText(String.format(Locale.US, "%04d-%02d-%02d", y, m + 1, d)),
                cal.get(Calendar.YEAR),
                cal.get(Calendar.MONTH),
                cal.get(Calendar.DAY_OF_MONTH)
            );
            dpd.setButton(DialogInterface.BUTTON_NEUTRAL, "Clear", (dlg, which) -> nextDt.setText(""));
            dpd.show();
        });

        visitPreview = new ImageView(this);
        visitPreview.setVisibility(pendingVisitJpeg != null ? View.VISIBLE : View.GONE);
        if (pendingVisitJpeg != null) {
            visitPreview.setImageBitmap(BitmapFactory.decodeByteArray(pendingVisitJpeg, 0, pendingVisitJpeg.length));
        }
        LinearLayout.LayoutParams imgLp = new LinearLayout.LayoutParams(dp(120), dp(120));
        imgLp.bottomMargin = dp(8);
        c.addView(visitPreview, imgLp);
        btn(c, "Capture Store / Selfie Photo (Required)", 0xFFE6EFF2, NAVY, () -> openCamera(REQ_CAM_VISIT));

        View sep1 = new View(this);
        sep1.setBackgroundColor(LINE);
        LinearLayout.LayoutParams sep1Lp = new LinearLayout.LayoutParams(-1, dp(1));
        sep1Lp.setMargins(0, dp(16), 0, dp(12));
        c.addView(sep1, sep1Lp);

        // Toggle 1: Optional Order Details
        LinearLayout ordHeader = new LinearLayout(this);
        ordHeader.setOrientation(LinearLayout.HORIZONTAL);
        ordHeader.setGravity(Gravity.CENTER_VERTICAL);
        ordHeader.setPadding(0, dp(4), 0, dp(4));
        TextView ordLbl = new TextView(this);
        ordLbl.setText("Add Order Details");
        ordLbl.setTextSize(15);
        ordLbl.setTextColor(BLUE);
        ordLbl.setTypeface(pop, Typeface.BOLD);
        ordHeader.addView(ordLbl, new LinearLayout.LayoutParams(0, -2, 1f));
        Switch ordToggle = new Switch(this);
        ordToggle.setChecked(visitIncludeOrder);
        ordHeader.addView(ordToggle);
        c.addView(ordHeader);

        LinearLayout ordBox = new LinearLayout(this);
        ordBox.setOrientation(LinearLayout.VERTICAL);
        ordBox.setVisibility(visitIncludeOrder ? View.VISIBLE : View.GONE);
        EditText ordSku = input(ordBox, "Product / SKU", "", InputType.TYPE_CLASS_TEXT);
        EditText ordQty = input(ordBox, "Quantity", "", InputType.TYPE_CLASS_NUMBER);
        EditText ordPrice = input(ordBox, "Unit Price ₹", "", InputType.TYPE_CLASS_NUMBER | InputType.TYPE_NUMBER_FLAG_DECIMAL);
        EditText ordNotes = input(ordBox, "Order Notes (Optional)", "", InputType.TYPE_CLASS_TEXT);
        c.addView(ordBox);
        ordToggle.setOnCheckedChangeListener((b, checked) -> {
            visitIncludeOrder = checked;
            ordBox.setVisibility(checked ? View.VISIBLE : View.GONE);
        });
        ordHeader.setOnClickListener(v -> ordToggle.toggle());

        View sep2 = new View(this);
        sep2.setBackgroundColor(LINE);
        LinearLayout.LayoutParams sep2Lp = new LinearLayout.LayoutParams(-1, dp(1));
        sep2Lp.setMargins(0, dp(10), 0, dp(12));
        c.addView(sep2, sep2Lp);

        // Toggle 2: Optional Payment Collection
        LinearLayout payHeader = new LinearLayout(this);
        payHeader.setOrientation(LinearLayout.HORIZONTAL);
        payHeader.setGravity(Gravity.CENTER_VERTICAL);
        payHeader.setPadding(0, dp(4), 0, dp(4));
        TextView payLbl = new TextView(this);
        payLbl.setText("Add Payment Collection");
        payLbl.setTextSize(15);
        payLbl.setTextColor(0xFFB45309);
        payLbl.setTypeface(pop, Typeface.BOLD);
        payHeader.addView(payLbl, new LinearLayout.LayoutParams(0, -2, 1f));
        Switch payToggle = new Switch(this);
        payToggle.setChecked(visitIncludePayment);
        payHeader.addView(payToggle);
        c.addView(payHeader);

        LinearLayout payBox = new LinearLayout(this);
        payBox.setOrientation(LinearLayout.VERTICAL);
        payBox.setVisibility(visitIncludePayment ? View.VISIBLE : View.GONE);
        EditText payAmt = input(payBox, "Amount Collected (₹)", "", InputType.TYPE_CLASS_NUMBER | InputType.TYPE_NUMBER_FLAG_DECIMAL);
        Spinner payMode = dropdown(payBox, "Payment Mode", new String[]{"upi", "cash", "bank_transfer", "cheque"});
        EditText payRef = input(payBox, "Reference / UTR Number (Optional)", "", InputType.TYPE_CLASS_TEXT);
        EditText payNotes = input(payBox, "Payment Notes (Optional)", "", InputType.TYPE_CLASS_TEXT);
        c.addView(payBox);
        payToggle.setOnCheckedChangeListener((b, checked) -> {
            visitIncludePayment = checked;
            payBox.setVisibility(checked ? View.VISIBLE : View.GONE);
        });
        payHeader.setOnClickListener(v -> payToggle.toggle());

        btn(c, "Submit Visit", BLUE, 0xFFFFFFFF, () -> {
            String co = comp.getText().toString().trim();
            String pe = person.getText().toString().trim();
            if (co.isEmpty() || pe.isEmpty()) {
                toast("Company name and Person met are required.");
                return;
            }
            if (pendingVisitJpeg == null) {
                toast("Selfie / store photo is required before submitting visit.");
                openCamera(REQ_CAM_VISIT);
                return;
            }
            boolean doOrder = ordToggle.isChecked();
            String sSku = ordSku.getText().toString().trim();
            String sQty = ordQty.getText().toString().trim();
            String sPrice = ordPrice.getText().toString().trim();
            int qVal = 0;
            double pVal = 0;
            if (doOrder) {
                if (sSku.isEmpty() || sQty.isEmpty() || sPrice.isEmpty()) {
                    toast("Enter SKU, Quantity, and Unit Price for the order (or turn off Order toggle).");
                    return;
                }
                try {
                    qVal = Integer.parseInt(sQty);
                    pVal = Double.parseDouble(sPrice);
                    if (qVal <= 0 || pVal <= 0) throw new IllegalArgumentException();
                } catch (Exception ex) {
                    toast("Enter valid positive Quantity and Unit Price.");
                    return;
                }
            }
            boolean doPayment = payToggle.isChecked();
            String sPayAmt = payAmt.getText().toString().trim();
            double payVal = 0;
            if (doPayment) {
                if (sPayAmt.isEmpty()) {
                    toast("Enter collected amount (or turn off Payment toggle).");
                    return;
                }
                try {
                    payVal = Double.parseDouble(sPayAmt);
                    if (payVal <= 0) throw new IllegalArgumentException();
                } catch (Exception ex) {
                    toast("Enter valid positive Payment Amount.");
                    return;
                }
            }
            boolean hasLoc = checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
                || checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;
            if (!hasLoc) {
                requestPermissions(new String[]{Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION}, REQ_LOC);
                return;
            }
            Location loc = bestLocation();
            if (loc == null) {
                toast("GPS location not ready. Please turn on Location and try again.");
                return;
            }
            Map<String, String> f = new HashMap<>();
            f.put("company_name", co);
            f.put("person_met", pe);
            f.put("person_phone", phone.getText().toString().trim());
            f.put("category", String.valueOf(cat.getSelectedItem()));
            f.put("notes", notes.getText().toString().trim());
            f.put("next_visit_date", nextDt.getText().toString().trim());
            if (!prefillStopId.isEmpty()) f.put("route_stop_id", prefillStopId);
            f.put("lat", String.valueOf(loc.getLatitude()));
            f.put("lon", String.valueOf(loc.getLongitude()));
            f.put("accuracy", String.valueOf(loc.getAccuracy()));
            final int finalQ = qVal;
            final double finalP = pVal;
            final double finalPay = payVal;
            final String finalPayMode = String.valueOf(payMode.getSelectedItem());
            final String finalPayRef = payRef.getText().toString().trim();
            final String finalPayNotes = payNotes.getText().toString().trim();
            final String finalOrdNotes = ordNotes.getText().toString().trim();
            toast("Uploading visit...");
            ApiClient.uploadMultipart(this, "/api/visits", f, "photo", pendingVisitJpeg, "visit.jpg", (ok, data, err) -> {
                if (!ok) { toast(err); return; }
                pendingVisitJpeg = null;
                prefillCompany = "";
                prefillStopId = "";
                JSONObject vObj = data != null ? data.optJSONObject("visit") : null;
                String visitId = vObj != null ? vObj.optString("id", "") : "";
                submitFollowups(co, visitId, doOrder, sSku, finalQ, finalP, finalOrdNotes, doPayment, finalPay, finalPayMode, finalPayRef, finalPayNotes);
            });
        });
        btn(c, "Back", 0xFFE6EFF2, NAVY, () -> {
            prefillCompany = "";
            prefillStopId = "";
            visitIncludeOrder = false;
            visitIncludePayment = false;
            subForm = "";
            render();
        });
    }

    void submitFollowups(String co, String visitId,
                         boolean doOrder, String sku, int qty, double price, String ordNotes,
                         boolean doPayment, double payAmt, String payMode, String payRef, String payNotes) {
        Runnable finish = () -> runOnUiThread(() -> {
            visitIncludeOrder = false;
            visitIncludePayment = false;
            tab = "Home";
            subForm = "";
            render();
        });
        Runnable runPayment = () -> {
            if (!doPayment) { finish.run(); return; }
            try {
                JSONObject pb = new JSONObject()
                    .put("company_name", co)
                    .put("amount", payAmt)
                    .put("mode", payMode)
                    .put("reference_no", payRef)
                    .put("notes", payNotes);
                if (!visitId.isEmpty()) pb.put("visit_id", visitId);
                ApiClient.request(this, "POST", "/api/payments", pb, (okP, dP, eP) -> {
                    toast(okP ? (doOrder ? "Visit, Order & Payment saved!" : "Visit & Payment saved!") : ("Visit saved, payment failed: " + eP));
                    finish.run();
                });
            } catch (Exception ex) {
                finish.run();
            }
        };
        if (doOrder) {
            try {
                JSONObject ob = new JSONObject()
                    .put("company_name", co)
                    .put("sku", sku)
                    .put("qty", qty)
                    .put("unit_price", price)
                    .put("notes", ordNotes);
                if (!visitId.isEmpty()) ob.put("visit_id", visitId);
                ApiClient.request(this, "POST", "/api/orders", ob, (okO, dO, eO) -> {
                    if (!okO) {
                        toast("Visit saved, order failed: " + eO);
                    } else if (!doPayment) {
                        JSONObject t = dO != null ? dO.optJSONObject("target") : null;
                        toast(t != null
                            ? "Visit & Order saved! Remaining Target: ₹" + Math.round(t.optDouble("remaining_amount"))
                            : "Visit & Order saved!");
                    }
                    runPayment.run();
                });
                return;
            } catch (Exception ex) {
                runPayment.run();
                return;
            }
        }
        if (doPayment) {
            runPayment.run();
            return;
        }
        toast("Visit uploaded to Admin!");
        finish.run();
    }

    void renderDeliveryForm() {
        LinearLayout c = card();
        txt(c, "Order Delivery (Out-of-Beat)", 20, NAVY, true);
        txt(c, "Share delivery details for orders delivered outside your assigned beat.", 12, GRAY, false);

        EditText comp = input(c, "Store / Party Name *", "", InputType.TYPE_CLASS_TEXT);
        EditText addr = input(c, "Delivery Address / Area (Optional)", "", InputType.TYPE_CLASS_TEXT);
        EditText recName = input(c, "Delivered To (Receiver Name) *", "", InputType.TYPE_CLASS_TEXT);
        EditText recPhone = input(c, "Receiver Phone (Optional)", "", InputType.TYPE_CLASS_PHONE);
        EditText ordRef = input(c, "Order / Invoice No. (Optional)", "", InputType.TYPE_CLASS_TEXT);
        EditText items = input(c, "Items / Qty Delivered *", "", InputType.TYPE_CLASS_TEXT);
        EditText notes = input(c, "Delivery Notes (Optional)", "", InputType.TYPE_CLASS_TEXT);

        deliveryPreview = new ImageView(this);
        deliveryPreview.setVisibility(pendingDeliveryJpeg != null ? View.VISIBLE : View.GONE);
        if (pendingDeliveryJpeg != null) {
            deliveryPreview.setImageBitmap(BitmapFactory.decodeByteArray(pendingDeliveryJpeg, 0, pendingDeliveryJpeg.length));
        }
        LinearLayout.LayoutParams imgLp = new LinearLayout.LayoutParams(dp(120), dp(120));
        imgLp.bottomMargin = dp(8);
        c.addView(deliveryPreview, imgLp);
        btn(c, "Capture Delivery Photo (Optional)", 0xFFE6EFF2, NAVY, () -> openCamera(REQ_CAM_DELIVERY));

        btn(c, "Submit Delivery", 0xFF0F766E, 0xFFFFFFFF, () -> {
            String co = comp.getText().toString().trim();
            String rn = recName.getText().toString().trim();
            String it = items.getText().toString().trim();
            if (co.isEmpty() || rn.isEmpty() || it.isEmpty()) {
                toast("Store/Party Name, Receiver Name, and Items Delivered are required.");
                return;
            }
            Map<String, String> f = new HashMap<>();
            f.put("company_name", co);
            f.put("address", addr.getText().toString().trim());
            f.put("receiver_name", rn);
            f.put("receiver_phone", recPhone.getText().toString().trim());
            f.put("order_ref", ordRef.getText().toString().trim());
            f.put("items_summary", it);
            f.put("notes", notes.getText().toString().trim());
            Location loc = bestLocation();
            if (loc != null) {
                f.put("lat", String.valueOf(loc.getLatitude()));
                f.put("lon", String.valueOf(loc.getLongitude()));
                f.put("accuracy", String.valueOf(loc.getAccuracy()));
            }
            toast("Submitting delivery...");
            ApiClient.uploadMultipart(this, "/api/deliveries", f, "photo", pendingDeliveryJpeg, "delivery.jpg", (ok, data, err) -> {
                if (!ok) { toast(err); return; }
                pendingDeliveryJpeg = null;
                toast("Delivery details shared with Admin!");
                runOnUiThread(() -> { tab = "Home"; subForm = ""; render(); });
            });
        });
        btn(c, "Back", 0xFFE6EFF2, NAVY, () -> {
            pendingDeliveryJpeg = null;
            subForm = "";
            render();
        });
    }

    void renderOrderForm() {
        LinearLayout c = card();
        txt(c, "Book Sales Order", 20, NAVY, true);

        EditText comp = input(c, "Company / Store Name", "", InputType.TYPE_CLASS_TEXT);
        EditText sku = input(c, "Product / SKU", "", InputType.TYPE_CLASS_TEXT);
        EditText qty = input(c, "Quantity", "", InputType.TYPE_CLASS_NUMBER);
        EditText price = input(c, "Unit Price (₹)", "", InputType.TYPE_CLASS_NUMBER | InputType.TYPE_NUMBER_FLAG_DECIMAL);
        EditText notes = input(c, "Order Notes", "", InputType.TYPE_CLASS_TEXT);

        btn(c, "Submit Order", GREEN, 0xFF04281B, () -> {
            try {
                JSONObject b = new JSONObject()
                    .put("company_name", comp.getText().toString().trim())
                    .put("sku", sku.getText().toString().trim())
                    .put("qty", Integer.parseInt(qty.getText().toString().trim()))
                    .put("unit_price", Double.parseDouble(price.getText().toString().trim()))
                    .put("notes", notes.getText().toString().trim());
                toast("Submitting order...");
                ApiClient.request(this, "POST", "/api/orders", b, (ok, data, err) -> {
                    if (!ok) { toast(err); return; }
                    JSONObject t = data.optJSONObject("target");
                    toast(t != null
                        ? "Order saved! Remaining Target: ₹" + Math.round(t.optDouble("remaining_amount"))
                        : "Order saved!");
                    runOnUiThread(() -> { tab = "Home"; subForm = ""; render(); });
                });
            } catch (Exception ex) {
                toast("Check company, SKU, quantity, and price.");
            }
        });
        btn(c, "Back", 0xFFE6EFF2, NAVY, () -> { subForm = ""; render(); });
    }

    void renderPaymentForm() {
        LinearLayout c = card();
        txt(c, "Record Payment Collection", 20, NAVY, true);

        EditText comp = input(c, "Company / Store Name", "", InputType.TYPE_CLASS_TEXT);
        EditText amt = input(c, "Amount Collected (₹)", "", InputType.TYPE_CLASS_NUMBER | InputType.TYPE_NUMBER_FLAG_DECIMAL);
        Spinner mode = dropdown(c, "Payment Mode", new String[]{"upi", "cash", "bank_transfer", "cheque"});
        EditText ref = input(c, "Reference / UTR Number", "", InputType.TYPE_CLASS_TEXT);
        EditText notes = input(c, "Notes", "", InputType.TYPE_CLASS_TEXT);

        btn(c, "Submit Payment", BLUE, 0xFFFFFFFF, () -> {
            try {
                JSONObject b = new JSONObject()
                    .put("company_name", comp.getText().toString().trim())
                    .put("amount", Double.parseDouble(amt.getText().toString().trim()))
                    .put("mode", String.valueOf(mode.getSelectedItem()))
                    .put("reference_no", ref.getText().toString().trim())
                    .put("notes", notes.getText().toString().trim());
                toast("Recording payment...");
                ApiClient.request(this, "POST", "/api/payments", b, (ok, data, err) -> {
                    if (!ok) { toast(err); return; }
                    toast("Payment recorded!");
                    runOnUiThread(() -> { tab = "Home"; subForm = ""; render(); });
                });
            } catch (Exception ex) {
                toast("Check company, amount, and payment mode.");
            }
        });
        btn(c, "Back", 0xFFE6EFF2, NAVY, () -> { subForm = ""; render(); });
    }

    String fmtTimeIST(long ms) {
        if (ms <= 0) return "—";
        SimpleDateFormat sdf = new SimpleDateFormat("hh:mm a", Locale.US);
        sdf.setTimeZone(TimeZone.getTimeZone("Asia/Kolkata"));
        return sdf.format(new Date(ms));
    }

    // ---------------- PROFILE / SETUP ----------------
    void renderProfile() {
        String name = ApiClient.prefs(this).getString("user_name", "Field Rep");
        String phone = ApiClient.prefs(this).getString("user_phone", "");
        String territory = ApiClient.prefs(this).getString("user_territory", "");

        String initials = "FR";
        String[] parts = name.trim().split("\\s+");
        if (parts.length >= 2) initials = ("" + parts[0].charAt(0) + parts[1].charAt(0)).toUpperCase();
        else if (parts.length == 1 && !parts[0].isEmpty()) initials = parts[0].substring(0, Math.min(2, parts[0].length())).toUpperCase();

        LinearLayout hero = new LinearLayout(this);
        hero.setOrientation(LinearLayout.HORIZONTAL);
        hero.setGravity(Gravity.CENTER_VERTICAL);
        GradientDrawable hbg = new GradientDrawable(GradientDrawable.Orientation.TL_BR, new int[]{NAVY, BLUE});
        hbg.setCornerRadius(dp(18));
        hero.setBackground(hbg);
        hero.setPadding(dp(20), dp(20), dp(20), dp(20));
        hero.setElevation(dp(4));
        LinearLayout.LayoutParams hlp = new LinearLayout.LayoutParams(-1, -2);
        hlp.bottomMargin = dp(14);
        body.addView(hero, hlp);

        TextView avatar = new TextView(this);
        avatar.setText(initials);
        avatar.setTextSize(20);
        avatar.setTextColor(NAVY);
        avatar.setTypeface(pop, Typeface.BOLD);
        avatar.setGravity(Gravity.CENTER);
        avatar.setBackground(pill(0xFF9AF0CE, 30));
        LinearLayout.LayoutParams alp = new LinearLayout.LayoutParams(dp(56), dp(56));
        alp.rightMargin = dp(16);
        hero.addView(avatar, alp);

        LinearLayout hInfo = new LinearLayout(this);
        hInfo.setOrientation(LinearLayout.VERTICAL);
        txt(hInfo, name, 20, 0xFFFFFFFF, true);
        if (!territory.isEmpty()) txt(hInfo, territory, 13, 0xFF9AF0CE, true);
        hero.addView(hInfo, new LinearLayout.LayoutParams(0, -2, 1f));

        LinearLayout c = card();
        txt(c, "Account & Device Details", 16, NAVY, true);
        infoRow(c, "Phone / Login ID", phone.isEmpty() ? "—" : phone);
        infoRow(c, "Territory", territory.isEmpty() ? "—" : territory);
        infoRow(c, "Device ID", SupportForegroundService.deviceId(this));
        infoRow(c, "Live Support", SupportForegroundService.signalingConnected ? "Online" : "Connecting");
        infoRow(c, "Office Server", "Connected");

        btn(c, "Sign Out", 0xFFFFE4E6, 0xFFBE123C, () -> {
            try { stopService(new Intent(this, TrackingService.class)); } catch (Throwable ignored) {}
            try { stopService(new Intent(this, SupportForegroundService.class)); } catch (Throwable ignored) {}
            ApiClient.prefs(this).edit().remove("token").apply();
            render();
        });

        // Monthly Attendance & Times Card inside Profile
        String ym = selectedMonth.toString();
        LinearLayout attCard = card();
        LinearLayout mRow = new LinearLayout(this);
        mRow.setOrientation(LinearLayout.HORIZONTAL);
        mRow.setGravity(Gravity.CENTER_VERTICAL);

        Button prevBtn = new Button(this);
        prevBtn.setText("◀");
        prevBtn.setTextColor(NAVY);
        prevBtn.setBackground(pill(BG, 8));
        prevBtn.setStateListAnimator(null);
        prevBtn.setOnClickListener(v -> { selectedMonth = selectedMonth.minusMonths(1); render(); });
        mRow.addView(prevBtn, new LinearLayout.LayoutParams(dp(40), dp(36)));

        TextView mTv = new TextView(this);
        mTv.setText("Attendance · " + ym);
        mTv.setTextSize(15);
        mTv.setTextColor(NAVY);
        mTv.setTypeface(pop, Typeface.BOLD);
        mTv.setGravity(Gravity.CENTER);
        mRow.addView(mTv, new LinearLayout.LayoutParams(0, -2, 1f));

        Button nextBtn = new Button(this);
        nextBtn.setText("▶");
        nextBtn.setTextColor(NAVY);
        nextBtn.setBackground(pill(BG, 8));
        nextBtn.setStateListAnimator(null);
        nextBtn.setOnClickListener(v -> { selectedMonth = selectedMonth.plusMonths(1); render(); });
        mRow.addView(nextBtn, new LinearLayout.LayoutParams(dp(40), dp(36)));
        attCard.addView(mRow);

        TextView sumTv = txt(attCard, "Loading attendance...", 12, BLUE, true);
        ((LinearLayout.LayoutParams) sumTv.getLayoutParams()).topMargin = dp(8);

        LinearLayout attList = new LinearLayout(this);
        attList.setOrientation(LinearLayout.VERTICAL);
        attCard.addView(attList, new LinearLayout.LayoutParams(-1, -2));

        ApiClient.request(this, "GET", "/api/attendance?month=" + ym, null, (ok, data, err) -> runOnUiThread(() -> {
            if (!ok || data == null) {
                sumTv.setText("Could not load attendance (" + err + ")");
                return;
            }
            JSONArray arr = data.optJSONArray("attendance");
            if (arr == null || arr.length() == 0) {
                sumTv.setText("0 Days Present · 0 Shifts");
                txt(attList, "No attendance records for " + ym + ".", 12, GRAY, false);
                return;
            }
            HashSet<String> days = new HashSet<>();
            for (int i = 0; i < arr.length(); i++) days.add(arr.optJSONObject(i).optString("work_date"));
            sumTv.setText(days.size() + " Day(s) Present · " + arr.length() + " Shift(s)");

            attList.removeAllViews();
            for (int i = 0; i < arr.length(); i++) {
                JSONObject a = arr.optJSONObject(i);
                LinearLayout row = new LinearLayout(this);
                row.setOrientation(LinearLayout.VERTICAL);
                row.setBackground(cardBg(BG, 10, LINE));
                row.setPadding(dp(12), dp(10), dp(12), dp(10));
                LinearLayout.LayoutParams rlp = new LinearLayout.LayoutParams(-1, -2);
                rlp.topMargin = dp(8);

                LinearLayout top = new LinearLayout(this);
                top.setOrientation(LinearLayout.HORIZONTAL);
                top.setGravity(Gravity.CENTER_VERTICAL);
                TextView dt = new TextView(this);
                dt.setText(a.optString("work_date"));
                dt.setTextSize(14);
                dt.setTextColor(NAVY);
                dt.setTypeface(pop, Typeface.BOLD);
                top.addView(dt, new LinearLayout.LayoutParams(0, -2, 1f));

                String st = a.optString("status", "on_duty");
                boolean active = "on_duty".equals(st);
                badgePill(top, active ? "ON DUTY" : "COMPLETED", active ? 0xFFE2F7EF : 0xFFDBEAFE, active ? 0xFF065F46 : BLUE);
                row.addView(top);

                long inMs = a.optLong("check_in_at", 0);
                long outMs = a.optLong("check_out_at", 0);
                txt(row, "In: " + fmtTimeIST(inMs) + "  ·  Out: " + (outMs > 0 ? fmtTimeIST(outMs) : "Active"), 12, INK, false);
                if (outMs > inMs && inMs > 0) {
                    long mins = (outMs - inMs) / 60000L;
                    txt(row, "Duration: " + (mins / 60) + "h " + (mins % 60) + "m", 11, GREEN, true);
                }
                attList.addView(row, rlp);
            }
        }));
    }

    void infoRow(LinearLayout p, String label, String val) {
        LinearLayout row = new LinearLayout(this);
        row.setOrientation(LinearLayout.HORIZONTAL);
        row.setPadding(0, dp(10), 0, dp(10));
        TextView l = new TextView(this);
        l.setText(label);
        l.setTextSize(13);
        l.setTextColor(GRAY);
        l.setTypeface(pop);
        row.addView(l, new LinearLayout.LayoutParams(0, -2, 1f));

        TextView v = new TextView(this);
        v.setText(val);
        v.setTextSize(13);
        v.setTextColor(INK);
        v.setTypeface(pop, Typeface.BOLD);
        row.addView(v);
        p.addView(row);

        View div = new View(this);
        div.setBackgroundColor(LINE);
        p.addView(div, new LinearLayout.LayoutParams(-1, dp(1)));
    }
}
