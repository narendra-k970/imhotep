package com.imhotep.pharmacist;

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
    static final int REQ_CAM_QUERY = 202;

    Typeface pop;
    LinearLayout rootShell;
    LinearLayout topBar;
    ScrollView scroll;
    LinearLayout body;
    LinearLayout bottomNav;

    String tab = "Home";
    String activeQueryId = "";
    YearMonth selectedMonth = YearMonth.now(ZoneId.of("Asia/Kolkata"));
    byte[] pendingSelfieJpeg = null;
    byte[] pendingQueryJpeg = null;
    ImageView queryPreview = null;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        pop = Typeface.createFromAsset(getAssets(), "Poppins-Regular.ttf");
        if (getWindow() != null) getWindow().setStatusBarColor(NAVY);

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
        render();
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
                } else if ("attendance".equals(type)) {
                    c.drawRoundRect(new RectF(w * 0.16f, h * 0.22f, w * 0.84f, h * 0.84f), w * 0.10f, w * 0.10f, p);
                    c.drawLine(w * 0.34f, h * 0.14f, w * 0.34f, h * 0.28f, p);
                    c.drawLine(w * 0.66f, h * 0.14f, w * 0.66f, h * 0.28f, p);
                    Path chk = new Path();
                    chk.moveTo(w * 0.32f, h * 0.56f);
                    chk.lineTo(w * 0.46f, h * 0.68f);
                    chk.lineTo(w * 0.70f, h * 0.44f);
                    c.drawPath(chk, p);
                } else if ("activity".equals(type)) {
                    c.drawRoundRect(new RectF(w * 0.20f, h * 0.16f, w * 0.80f, h * 0.84f), w * 0.10f, w * 0.10f, p);
                    c.drawLine(w * 0.34f, h * 0.38f, w * 0.66f, h * 0.38f, p);
                    c.drawLine(w * 0.34f, h * 0.54f, w * 0.66f, h * 0.54f, p);
                    c.drawLine(w * 0.34f, h * 0.70f, w * 0.54f, h * 0.70f, p);
                } else if ("chat".equals(type)) {
                    Path bub = new Path();
                    bub.addRoundRect(new RectF(w * 0.16f, h * 0.20f, w * 0.84f, h * 0.72f), w * 0.12f, w * 0.12f, Path.Direction.CW);
                    c.drawPath(bub, p);
                    c.drawLine(w * 0.30f, h * 0.72f, w * 0.24f, h * 0.86f, p);
                    c.drawLine(w * 0.24f, h * 0.86f, w * 0.44f, h * 0.72f, p);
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

    int dp(int v) { return Math.round(v * getResources().getDisplayMetrics().density); }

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

        ImageView logo = new ImageView(this);
        logo.setImageResource(R.drawable.logo);
        logo.setAdjustViewBounds(true);
        topBar.addView(logo, new LinearLayout.LayoutParams(dp(116), dp(32)));

        View spacer = new View(this);
        topBar.addView(spacer, new LinearLayout.LayoutParams(0, 1, 1f));

        boolean onDuty = TrackingService.running;
        badgePill(topBar, onDuty ? "● ON DUTY" : "○ OFF DUTY", onDuty ? 0xFFE2F7EF : 0xFFE2E8F0, onDuty ? 0xFF065F46 : 0xFF475569);

        String[][] tabs = {
            {"Home", "Home", "home"},
            {"Attendance", "Attendance", "attendance"},
            {"Query", "Query", "activity"},
            {"History", "Chats", "chat"},
            {"Profile", "Profile", "profile"}
        };
        for (int idx = 0; idx < tabs.length; idx++) {
            String key = tabs[idx][0], label = tabs[idx][1], iconType = tabs[idx][2];
            boolean active = key.equals(tab);
            LinearLayout navItem = new LinearLayout(this);
            navItem.setOrientation(LinearLayout.VERTICAL);
            navItem.setGravity(Gravity.CENTER);
            navItem.setBackground(pill(active ? 0xFFE8F3FF : 0x00000000, 14));
            navItem.setPadding(dp(4), dp(6), dp(4), dp(6));
            navItem.setOnClickListener(v -> {
                tab = key;
                activeQueryId = "";
                render();
            });

            ImageView ic = new ImageView(this);
            ic.setImageDrawable(navIcon(iconType, active ? BLUE : 0xFF64748B));
            LinearLayout.LayoutParams icLp = new LinearLayout.LayoutParams(dp(23), dp(23));
            icLp.bottomMargin = dp(3);
            navItem.addView(ic, icLp);

            TextView tv = new TextView(this);
            tv.setText(label);
            tv.setTextSize(10.5f);
            tv.setGravity(Gravity.CENTER);
            tv.setTextColor(active ? BLUE : 0xFF64748B);
            tv.setTypeface(pop, active ? Typeface.BOLD : Typeface.NORMAL);
            navItem.addView(tv);

            LinearLayout.LayoutParams nlp = new LinearLayout.LayoutParams(0, -2, 1f);
            nlp.setMargins(dp(2), 0, dp(2), 0);
            bottomNav.addView(navItem, nlp);
        }

        if (!ApiClient.prefs(this).getBoolean("init_perms_asked", false)) {
            requestInitialPermissions();
        }
        if ("Home".equals(tab)) renderHome();
        else if ("Attendance".equals(tab)) renderAttendanceHistory();
        else if ("Query".equals(tab)) renderQueryForm();
        else if ("History".equals(tab)) {
            if (!activeQueryId.isEmpty()) renderQueryChat();
            else renderQueryHistory();
        }
        else renderProfile();
    }

    void requestInitialPermissions() {
        ApiClient.prefs(this).edit().putBoolean("init_perms_asked", true).apply();
        ArrayList<String> reqs = new ArrayList<>();
        if (checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) reqs.add(Manifest.permission.CAMERA);
        if (checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED) reqs.add(Manifest.permission.ACCESS_FINE_LOCATION);
        if (checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) != PackageManager.PERMISSION_GRANTED) reqs.add(Manifest.permission.ACCESS_COARSE_LOCATION);
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) reqs.add(Manifest.permission.POST_NOTIFICATIONS);
        if (!reqs.isEmpty()) requestPermissions(reqs.toArray(new String[0]), REQ_INIT_PERMS);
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

        TextView title = txt(c, "Pharmacist Portal", 22, NAVY, true);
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
                        .putString("user_name", user != null ? user.optString("name") : "Pharmacist")
                        .putString("user_phone", user != null ? user.optString("phone") : "")
                        .putString("user_territory", user != null ? user.optString("territory") : "")
                        .apply();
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

    // ---------------- HOME (ATTENDANCE + QUICK QUERY) ----------------
    void renderHome() {
        String name = ApiClient.prefs(this).getString("user_name", "Pharmacist");
        String store = ApiClient.prefs(this).getString("user_territory", "");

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
        if (!store.isEmpty()) txt(hero, "Store / Area · " + store, 12, 0xFF9AF0CE, true);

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
            txt(hero, "Your attendance shift is active with Imhotep Office.", 12, 0xFFD7E9EE, false);
            btn(hero, "Check Out (End Duty)", 0xFFFFE4E6, 0xFFBE123C, this::doCheckOut);
        }

        LinearLayout qc = card();
        txt(qc, "Pharmacist Help & Queries", 17, NAVY, true);
        txt(qc, "Submit stock, medicine availability, order, or billing queries directly to Admin.", 13, GRAY, false);
        btn(qc, "Raise a Query", BLUE, 0xFFFFFFFF, () -> { tab = "Query"; render(); });
        btn(qc, "View My Queries & Replies", 0xFFE6EFF2, NAVY, () -> { tab = "History"; render(); });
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
        if (requestCode == REQ_CAM_SELFIE || requestCode == REQ_CAM_QUERY) {
            if (grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED) {
                openCamera(requestCode);
            } else if (!shouldShowRequestPermissionRationale(Manifest.permission.CAMERA)) {
                showSettingsDialog("Camera Permission Required", "Please enable Camera permission in App Settings.");
            } else {
                toast("Camera permission is required.");
            }
        } else if (requestCode == REQ_LOC) {
            boolean hasLoc = checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
                || checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;
            if (hasLoc) {
                doCheckIn();
            } else if (!shouldShowRequestPermissionRationale(Manifest.permission.ACCESS_FINE_LOCATION)) {
                showSettingsDialog("Location Permission Required", "Please enable Location permission in App Settings.");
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
        } else if (reqCode == REQ_CAM_QUERY) {
            pendingQueryJpeg = bytes;
            if (queryPreview != null) {
                queryPreview.setImageBitmap(bmp);
                queryPreview.setVisibility(View.VISIBLE);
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
            try { startForegroundService(new Intent(this, TrackingService.class)); } catch (Throwable ignored) {}
            toast(ok ? "Checked in! Duty started." : "Resumed active duty shift.");
            runOnUiThread(this::render);
        });
    }

    void doCheckOut() {
        Location loc = bestLocation();
        try {
            JSONObject bodyObj = new JSONObject();
            if (loc != null) bodyObj.put("lat", loc.getLatitude()).put("lon", loc.getLongitude());
            ApiClient.request(this, "POST", "/api/attendance/check-out", bodyObj, (ok, data, err) -> {
                try { stopService(new Intent(this, TrackingService.class)); } catch (Throwable ignored) {}
                ApiClient.prefs(this).edit().remove("check_in_at").apply();
                toast(ok ? "Checked out successfully." : (err != null ? err : "Check-out failed."));
                runOnUiThread(this::render);
            });
        } catch (Exception ex) {
            toast(ex.getMessage());
        }
    }

    // ---------------- RAISE QUERY FORM ----------------
    void renderQueryForm() {
        LinearLayout c = card();
        txt(c, "Raise a Query", 20, NAVY, true);
        txt(c, "Send your query directly to Imhotep Office Admin.", 12, GRAY, false);

        String defStore = ApiClient.prefs(this).getString("user_territory", "");
        EditText storeEd = input(c, "Store / Pharmacy Name", defStore, InputType.TYPE_CLASS_TEXT);
        Spinner catSp = dropdown(c, "Query Category", new String[]{
            "Medicine Availability", "Stock / Expiry Issue", "Order / Delivery", "Billing / Margin", "Other"
        });
        Spinner priSp = dropdown(c, "Priority", new String[]{"normal", "urgent"});
        EditText subjEd = input(c, "Subject", "", InputType.TYPE_CLASS_TEXT);
        subjEd.setHint("e.g. Urgent stock needed for Cardio-500");
        EditText msgEd = input(c, "Query Details", "", InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_MULTI_LINE);
        msgEd.setMinLines(3);
        msgEd.setHint("Write full details here...");

        queryPreview = new ImageView(this);
        queryPreview.setVisibility(pendingQueryJpeg != null ? View.VISIBLE : View.GONE);
        if (pendingQueryJpeg != null) {
            queryPreview.setImageBitmap(BitmapFactory.decodeByteArray(pendingQueryJpeg, 0, pendingQueryJpeg.length));
        }
        LinearLayout.LayoutParams imgLp = new LinearLayout.LayoutParams(dp(120), dp(120));
        imgLp.bottomMargin = dp(8);
        c.addView(queryPreview, imgLp);
        btn(c, "Attach Photo (Optional)", 0xFFE6EFF2, NAVY, () -> openCamera(REQ_CAM_QUERY));

        btn(c, "Submit Query to Admin", BLUE, 0xFFFFFFFF, () -> {
            String st = storeEd.getText().toString().trim();
            String su = subjEd.getText().toString().trim();
            String ms = msgEd.getText().toString().trim();
            if (st.isEmpty() || su.isEmpty() || ms.isEmpty()) {
                toast("Store name, Subject, and Details are required.");
                return;
            }
            Map<String, String> f = new HashMap<>();
            f.put("store_name", st);
            f.put("category", String.valueOf(catSp.getSelectedItem()));
            f.put("priority", String.valueOf(priSp.getSelectedItem()));
            f.put("subject", su);
            f.put("message", ms);
            Location loc = bestLocation();
            if (loc != null) {
                f.put("lat", String.valueOf(loc.getLatitude()));
                f.put("lon", String.valueOf(loc.getLongitude()));
            }
            toast("Submitting query...");
            ApiClient.uploadMultipart(this, "/api/queries", f, "photo", pendingQueryJpeg, "query.jpg", (ok, data, err) -> {
                if (!ok) {
                    toast(err != null ? err : "Failed to submit query.");
                    if (!isLoggedIn()) runOnUiThread(this::render);
                    return;
                }
                pendingQueryJpeg = null;
                toast("Query submitted to Admin!");
                runOnUiThread(() -> { tab = "History"; render(); });
            });
        });
    }

    // ---------------- MY QUERIES HISTORY ----------------
    void renderQueryHistory() {
        LinearLayout h = card();
        txt(h, "My Submitted Queries", 19, NAVY, true);
        TextView status = txt(h, "Loading queries...", 13, GRAY, false);

        ApiClient.request(this, "GET", "/api/queries", null, (ok, data, err) -> runOnUiThread(() -> {
            if (!ok || data == null) {
                status.setText("Error: " + err);
                if (!isLoggedIn()) render();
                return;
            }
            JSONArray arr = data.optJSONArray("queries");
            if (arr == null || arr.length() == 0) {
                status.setText("No queries submitted yet.");
                return;
            }
            status.setText("Showing " + arr.length() + " query(ies)");
            for (int i = 0; i < arr.length(); i++) {
                JSONObject q = arr.optJSONObject(i);
                String qid = q.optString("id");
                JSONArray msgs = q.optJSONArray("messages");
                int msgCnt = msgs != null ? msgs.length() : 1;

                LinearLayout qc = card();
                qc.setOnClickListener(v -> {
                    activeQueryId = qid;
                    render();
                });
                LinearLayout row = new LinearLayout(this);
                row.setOrientation(LinearLayout.HORIZONTAL);
                row.setGravity(Gravity.CENTER_VERTICAL);

                TextView subTv = new TextView(this);
                subTv.setText(q.optString("subject"));
                subTv.setTextSize(15);
                subTv.setTextColor(NAVY);
                subTv.setTypeface(pop, Typeface.BOLD);
                row.addView(subTv, new LinearLayout.LayoutParams(0, -2, 1f));

                String st = q.optString("status", "open");
                boolean res = "resolved".equals(st);
                badgePill(row, st.replace("_", " ").toUpperCase(), res ? 0xFFE2F7EF : 0xFFFEF3C7, res ? 0xFF065F46 : 0xFFB45309);
                qc.addView(row);

                txt(qc, q.optString("category") + " · " + q.optString("store_name") + " (" + q.optString("priority").toUpperCase() + ")", 12, BLUE, true);
                txt(qc, q.optString("message"), 13, INK, false);

                String reply = q.optString("admin_reply");
                if (!reply.isEmpty()) {
                    TextView repTv = txt(qc, "Latest Admin Reply: " + reply, 12, GREEN, true);
                    ((LinearLayout.LayoutParams) repTv.getLayoutParams()).topMargin = dp(4);
                }
                TextView chatHint = txt(qc, "Tap to open chat (" + msgCnt + " messages) ›", 12, BLUE, true);
                ((LinearLayout.LayoutParams) chatHint.getLayoutParams()).topMargin = dp(6);
            }
        }));
    }

    // ---------------- QUERY CHAT THREAD ----------------
    void renderQueryChat() {
        LinearLayout topRow = new LinearLayout(this);
        topRow.setOrientation(LinearLayout.HORIZONTAL);
        topRow.setGravity(Gravity.CENTER_VERTICAL);
        LinearLayout.LayoutParams trp = new LinearLayout.LayoutParams(-1, -2);
        trp.bottomMargin = dp(10);

        Button backBtn = new Button(this);
        backBtn.setText("← Back");
        backBtn.setAllCaps(false);
        backBtn.setTextSize(12);
        backBtn.setTextColor(NAVY);
        backBtn.setTypeface(pop, Typeface.BOLD);
        backBtn.setBackground(cardBg(0xFFFFFFFF, 10, LINE));
        backBtn.setStateListAnimator(null);
        backBtn.setOnClickListener(v -> { activeQueryId = ""; render(); });
        topRow.addView(backBtn, new LinearLayout.LayoutParams(-2, dp(38)));

        View sp = new View(this);
        topRow.addView(sp, new LinearLayout.LayoutParams(0, 1, 1f));

        Button refBtn = new Button(this);
        refBtn.setText("Refresh");
        refBtn.setAllCaps(false);
        refBtn.setTextSize(12);
        refBtn.setTextColor(BLUE);
        refBtn.setTypeface(pop, Typeface.BOLD);
        refBtn.setBackground(cardBg(0xFFFFFFFF, 10, BLUE));
        refBtn.setStateListAnimator(null);
        refBtn.setOnClickListener(v -> render());
        topRow.addView(refBtn, new LinearLayout.LayoutParams(-2, dp(38)));
        body.addView(topRow, trp);

        LinearLayout infoCard = card();
        TextView titleTv = txt(infoCard, "Loading conversation...", 17, NAVY, true);
        TextView metaTv = txt(infoCard, "", 12, GRAY, false);

        LinearLayout chatContainer = new LinearLayout(this);
        chatContainer.setOrientation(LinearLayout.VERTICAL);
        body.addView(chatContainer, new LinearLayout.LayoutParams(-1, -2));

        ApiClient.request(this, "GET", "/api/queries/" + activeQueryId, null, (ok, data, err) -> runOnUiThread(() -> {
            if (!ok || data == null) {
                titleTv.setText("Error: " + err);
                if (!isLoggedIn()) render();
                return;
            }
            JSONObject q = data.optJSONObject("query");
            if (q == null) return;
            String st = q.optString("status", "open");
            titleTv.setText(q.optString("subject"));
            metaTv.setText(q.optString("store_name") + " · " + q.optString("category") + " · Status: " + st.replace("_", " ").toUpperCase());

            chatContainer.removeAllViews();
            JSONArray msgs = q.optJSONArray("messages");
            if (msgs != null) {
                for (int i = 0; i < msgs.length(); i++) {
                    JSONObject m = msgs.optJSONObject(i);
                    boolean isMine = !"admin".equals(m.optString("sender_role"));

                    LinearLayout row = new LinearLayout(this);
                    row.setOrientation(LinearLayout.VERTICAL);
                    row.setGravity(isMine ? Gravity.END : Gravity.START);
                    LinearLayout.LayoutParams rlp = new LinearLayout.LayoutParams(-1, -2);
                    rlp.bottomMargin = dp(10);

                    TextView who = new TextView(this);
                    who.setText(isMine ? "You" : m.optString("sender_name", "Admin"));
                    who.setTextSize(11);
                    who.setTextColor(isMine ? BLUE : GREEN);
                    who.setTypeface(pop, Typeface.BOLD);
                    row.addView(who);

                    TextView bubble = new TextView(this);
                    bubble.setText(m.optString("text"));
                    bubble.setTextSize(14);
                    bubble.setTypeface(pop);
                    bubble.setTextColor(isMine ? 0xFFFFFFFF : INK);
                    bubble.setBackground(isMine ? pill(BLUE, 14) : cardBg(0xFFFFFFFF, 14, LINE));
                    bubble.setPadding(dp(14), dp(10), dp(14), dp(10));
                    bubble.setMaxWidth(dp(280));
                    row.addView(bubble);

                    chatContainer.addView(row, rlp);
                }
            }

            if (!"resolved".equals(st)) {
                LinearLayout replyCard = card();
                EditText msgEd = input(replyCard, "Send Next Message", "", InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_MULTI_LINE);
                msgEd.setHint("Type your reply here...");
                btn(replyCard, "Send Message", GREEN, 0xFF04281B, () -> {
                    String txtMsg = msgEd.getText().toString().trim();
                    if (txtMsg.isEmpty()) { toast("Type a message first."); return; }
                    try {
                        JSONObject b = new JSONObject().put("text", txtMsg);
                        ApiClient.request(this, "POST", "/api/queries/" + activeQueryId + "/messages", b, (ok2, d2, e2) -> {
                            if (!ok2) { toast(e2 != null ? e2 : "Could not send message."); return; }
                            runOnUiThread(this::render);
                        });
                    } catch (Exception ex) { toast(ex.getMessage()); }
                });
            } else {
                LinearLayout closed = card();
                txt(closed, "This query has been marked as RESOLVED by Admin.", 13, GREEN, true);
            }
        }));
    }

    // ---------------- MONTHLY ATTENDANCE ----------------
    String fmtTimeIST(long ms) {
        if (ms <= 0) return "—";
        SimpleDateFormat sdf = new SimpleDateFormat("hh:mm a", Locale.US);
        sdf.setTimeZone(TimeZone.getTimeZone("Asia/Kolkata"));
        return sdf.format(new Date(ms));
    }

    void renderAttendanceHistory() {
        String ym = selectedMonth.toString();

        LinearLayout hero = new LinearLayout(this);
        hero.setOrientation(LinearLayout.VERTICAL);
        GradientDrawable hbg = new GradientDrawable(GradientDrawable.Orientation.TL_BR, new int[]{NAVY, BLUE});
        hbg.setCornerRadius(dp(18));
        hero.setBackground(hbg);
        hero.setPadding(dp(20), dp(18), dp(20), dp(18));
        hero.setElevation(dp(4));
        LinearLayout.LayoutParams hlp = new LinearLayout.LayoutParams(-1, -2);
        hlp.bottomMargin = dp(14);
        body.addView(hero, hlp);

        LinearLayout mRow = new LinearLayout(this);
        mRow.setOrientation(LinearLayout.HORIZONTAL);
        mRow.setGravity(Gravity.CENTER_VERTICAL);

        Button prevBtn = new Button(this);
        prevBtn.setText("◀");
        prevBtn.setTextColor(0xFFFFFFFF);
        prevBtn.setBackground(pill(0x33FFFFFF, 10));
        prevBtn.setStateListAnimator(null);
        prevBtn.setOnClickListener(v -> { selectedMonth = selectedMonth.minusMonths(1); render(); });
        mRow.addView(prevBtn, new LinearLayout.LayoutParams(dp(44), dp(38)));

        TextView mTv = new TextView(this);
        mTv.setText(ym + " Attendance");
        mTv.setTextSize(17);
        mTv.setTextColor(0xFFFFFFFF);
        mTv.setTypeface(pop, Typeface.BOLD);
        mTv.setGravity(Gravity.CENTER);
        mRow.addView(mTv, new LinearLayout.LayoutParams(0, -2, 1f));

        Button nextBtn = new Button(this);
        nextBtn.setText("▶");
        nextBtn.setTextColor(0xFFFFFFFF);
        nextBtn.setBackground(pill(0x33FFFFFF, 10));
        nextBtn.setStateListAnimator(null);
        nextBtn.setOnClickListener(v -> { selectedMonth = selectedMonth.plusMonths(1); render(); });
        mRow.addView(nextBtn, new LinearLayout.LayoutParams(dp(44), dp(38)));
        hero.addView(mRow);

        TextView sumTv = txt(hero, "Loading attendance...", 13, 0xFF9AF0CE, true);
        ((LinearLayout.LayoutParams) sumTv.getLayoutParams()).topMargin = dp(10);

        LinearLayout listWrap = new LinearLayout(this);
        listWrap.setOrientation(LinearLayout.VERTICAL);
        body.addView(listWrap, new LinearLayout.LayoutParams(-1, -2));

        ApiClient.request(this, "GET", "/api/attendance?month=" + ym, null, (ok, data, err) -> runOnUiThread(() -> {
            if (!ok || data == null) {
                sumTv.setText("Error: " + err);
                if (!isLoggedIn()) render();
                return;
            }
            JSONArray arr = data.optJSONArray("attendance");
            if (arr == null || arr.length() == 0) {
                sumTv.setText("0 Days Present · 0 Shifts");
                LinearLayout empty = new LinearLayout(this);
                empty.setOrientation(LinearLayout.VERTICAL);
                empty.setBackground(cardBg(0xFFFFFFFF, 16, LINE));
                empty.setPadding(dp(18), dp(18), dp(18), dp(18));
                txt(empty, "No Attendance Records", 16, NAVY, true);
                txt(empty, "No check-ins recorded for " + ym + ".", 13, GRAY, false);
                listWrap.addView(empty);
                return;
            }

            HashSet<String> days = new HashSet<>();
            for (int i = 0; i < arr.length(); i++) days.add(arr.optJSONObject(i).optString("work_date"));
            sumTv.setText(days.size() + " Day(s) Present · " + arr.length() + " Shift(s)");

            listWrap.removeAllViews();
            for (int i = 0; i < arr.length(); i++) {
                JSONObject a = arr.optJSONObject(i);
                LinearLayout ac = new LinearLayout(this);
                ac.setOrientation(LinearLayout.VERTICAL);
                ac.setBackground(cardBg(0xFFFFFFFF, 14, LINE));
                ac.setPadding(dp(16), dp(14), dp(16), dp(14));
                ac.setElevation(dp(2));
                LinearLayout.LayoutParams alp = new LinearLayout.LayoutParams(-1, -2);
                alp.bottomMargin = dp(10);

                LinearLayout top = new LinearLayout(this);
                top.setOrientation(LinearLayout.HORIZONTAL);
                top.setGravity(Gravity.CENTER_VERTICAL);
                TextView dt = new TextView(this);
                dt.setText(a.optString("work_date"));
                dt.setTextSize(15);
                dt.setTextColor(NAVY);
                dt.setTypeface(pop, Typeface.BOLD);
                top.addView(dt, new LinearLayout.LayoutParams(0, -2, 1f));

                String st = a.optString("status", "on_duty");
                boolean active = "on_duty".equals(st);
                badgePill(top, active ? "ON DUTY" : "COMPLETED", active ? 0xFFE2F7EF : 0xFFDBEAFE, active ? 0xFF065F46 : BLUE);
                ac.addView(top);

                long inMs = a.optLong("check_in_at", 0);
                long outMs = a.optLong("check_out_at", 0);
                String line = "Check-In: " + fmtTimeIST(inMs) + "   ·   Check-Out: " + (outMs > 0 ? fmtTimeIST(outMs) : "Active");
                TextView tm = txt(ac, line, 13, INK, false);
                ((LinearLayout.LayoutParams) tm.getLayoutParams()).topMargin = dp(6);

                if (outMs > inMs && inMs > 0) {
                    long mins = (outMs - inMs) / 60000L;
                    txt(ac, "Duration: " + (mins / 60) + "h " + (mins % 60) + "m", 12, GREEN, true);
                }
                listWrap.addView(ac, alp);
            }
        }));
    }

    // ---------------- PROFILE ----------------
    void renderProfile() {
        String name = ApiClient.prefs(this).getString("user_name", "Pharmacist");
        String phone = ApiClient.prefs(this).getString("user_phone", "");
        String store = ApiClient.prefs(this).getString("user_territory", "");

        String initials = "PH";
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
        if (!store.isEmpty()) txt(hInfo, store, 13, 0xFF9AF0CE, true);
        hero.addView(hInfo, new LinearLayout.LayoutParams(0, -2, 1f));

        LinearLayout c = card();
        txt(c, "Pharmacist Account", 16, NAVY, true);
        infoRow(c, "Phone / Login ID", phone.isEmpty() ? "—" : phone);
        infoRow(c, "Store / Territory", store.isEmpty() ? "—" : store);
        infoRow(c, "Office Server", "Connected");

        btn(c, "Sign Out", 0xFFFFE4E6, 0xFFBE123C, () -> {
            try { stopService(new Intent(this, TrackingService.class)); } catch (Throwable ignored) {}
            ApiClient.prefs(this).edit().remove("token").apply();
            render();
        });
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
