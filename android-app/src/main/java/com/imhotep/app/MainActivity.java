package com.imhotep.app;

import android.Manifest;
import android.app.*;
import android.content.*;
import android.content.pm.PackageManager;
import android.graphics.*;
import android.graphics.drawable.GradientDrawable;
import android.location.*;
import android.os.*;
import android.provider.MediaStore;
import android.text.InputType;
import android.view.*;
import android.widget.*;
import org.json.*;
import java.io.ByteArrayOutputStream;
import java.util.*;

public final class MainActivity extends Activity {
    static final int NAVY = 0xFF07394F;
    static final int BLUE = 0xFF023382;
    static final int GREEN = 0xFF00AC70;
    static final int BG = 0xFFF4F8F9;
    static final int INK = 0xFF16242B;
    static final int GRAY = 0xFF5A6D75;

    static final int REQ_LOC = 101;
    static final int REQ_CAM_SELFIE = 201;
    static final int REQ_CAM_VISIT = 202;

    Typeface pop;
    LinearLayout body;
    String tab = "Today";

    byte[] pendingSelfieJpeg = null;
    byte[] pendingVisitJpeg = null;
    ImageView selfiePreview = null;
    ImageView visitPreview = null;
    String prefillCompany = "";
    String prefillStopId = "";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        pop = Typeface.createFromAsset(getAssets(), "Poppins-Regular.ttf");

        ScrollView scroll = new ScrollView(this);
        scroll.setBackgroundColor(BG);
        body = new LinearLayout(this);
        body.setOrientation(LinearLayout.VERTICAL);
        body.setPadding(dp(16), dp(14), dp(16), dp(28));
        scroll.addView(body);
        setContentView(scroll);

        if (isLoggedIn()) startSupportSignaling();
        render();
    }

    void startSupportSignaling() {
        try {
            startForegroundService(new Intent(this, SupportForegroundService.class).setAction(SupportForegroundService.ACTION_START_SIGNALING));
        } catch (Exception ignored) {}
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

    LinearLayout card() {
        LinearLayout c = new LinearLayout(this);
        c.setOrientation(LinearLayout.VERTICAL);
        c.setBackground(pill(0xFFFFFFFF, 14));
        c.setPadding(dp(16), dp(16), dp(16), dp(16));
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(-1, -2);
        lp.bottomMargin = dp(12);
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

    EditText input(LinearLayout p, String label, String defVal, int inputType) {
        txt(p, label, 12, NAVY, true);
        EditText e = new EditText(this);
        e.setText(defVal);
        e.setInputType(inputType);
        e.setTextSize(14);
        e.setTextColor(INK);
        e.setTypeface(pop);
        e.setBackground(pill(BG, 8));
        e.setPadding(dp(12), dp(10), dp(12), dp(10));
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(-1, -2);
        lp.bottomMargin = dp(10);
        p.addView(e, lp);
        return e;
    }

    Button btn(LinearLayout p, String label, int bg, int fg, Runnable onClick) {
        Button b = new Button(this);
        b.setText(label);
        b.setAllCaps(false);
        b.setTextSize(14);
        b.setTextColor(fg);
        b.setTypeface(pop, Typeface.BOLD);
        b.setBackground(pill(bg, 10));
        b.setPadding(dp(14), dp(12), dp(14), dp(12));
        b.setOnClickListener(v -> onClick.run());
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(-1, -2);
        lp.topMargin = dp(6);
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

        // Header
        LinearLayout hdr = new LinearLayout(this);
        hdr.setOrientation(LinearLayout.HORIZONTAL);
        hdr.setGravity(Gravity.CENTER_VERTICAL);
        hdr.setPadding(0, dp(4), 0, dp(12));
        ImageView logo = new ImageView(this);
        logo.setImageResource(R.drawable.logo);
        logo.setAdjustViewBounds(true);
        hdr.addView(logo, new LinearLayout.LayoutParams(dp(125), dp(34)));
        TextView badge = new TextView(this);
        badge.setText(isLoggedIn() ? (TrackingService.running ? "  ● ON DUTY" : "  ○ OFF DUTY") : "  FIELD APP");
        badge.setTextSize(12);
        badge.setTextColor(TrackingService.running ? GREEN : GRAY);
        badge.setTypeface(pop, Typeface.BOLD);
        hdr.addView(badge);
        body.addView(hdr);

        if (!isLoggedIn()) {
            renderLogin();
            return;
        }

        // Bottom-style top nav tabs
        LinearLayout nav = new LinearLayout(this);
        nav.setOrientation(LinearLayout.HORIZONTAL);
        LinearLayout.LayoutParams navLp = new LinearLayout.LayoutParams(-1, -2);
        navLp.bottomMargin = dp(12);
        for (String t : new String[]{"Today", "Route", "Log", "Setup"}) {
            Button b = new Button(this);
            b.setText(t);
            b.setAllCaps(false);
            b.setTextSize(13);
            boolean active = t.equals(tab);
            b.setBackground(pill(active ? NAVY : 0xFFFFFFFF, 10));
            b.setTextColor(active ? 0xFFFFFFFF : NAVY);
            b.setTypeface(pop, Typeface.BOLD);
            b.setOnClickListener(v -> {
                tab = t;
                render();
            });
            LinearLayout.LayoutParams bp = new LinearLayout.LayoutParams(0, dp(42), 1);
            bp.setMargins(dp(2), 0, dp(2), 0);
            nav.addView(b, bp);
        }
        body.addView(nav, navLp);

        if ("Today".equals(tab)) renderToday();
        else if ("Route".equals(tab)) renderRoute();
        else if ("Log".equals(tab)) renderLogMenu();
        else renderSetup();
    }

    // ---------------- LOGIN ----------------
    void renderLogin() {
        LinearLayout c = card();
        txt(c, "Rep Sign In", 22, NAVY, true);
        txt(c, "Connect to your Imhotep Node.js backend.", 13, GRAY, false);

        EditText urlEd = input(c, "Server URL (Emulator: 10.0.2.2:4000 | Wi-Fi: PC IP)", ApiClient.baseUrl(this), InputType.TYPE_TEXT_VARIATION_URI);
        EditText idEd = input(c, "Phone or Email", "9876543210", InputType.TYPE_CLASS_TEXT);
        EditText passEd = input(c, "Password", "Rep@123456", InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD);

        btn(c, "Sign In", BLUE, 0xFFFFFFFF, () -> {
            String u = urlEd.getText().toString().trim();
            String id = idEd.getText().toString().trim();
            String pw = passEd.getText().toString();
            if (u.isEmpty() || id.isEmpty() || pw.isEmpty()) {
                toast("Enter server URL, phone, and password.");
                return;
            }
            ApiClient.prefs(this).edit().putString("base_url", u).apply();
            try {
                JSONObject bodyObj = new JSONObject().put("identifier", id).put("password", pw);
                ApiClient.request(this, "POST", "/api/auth/login", bodyObj, (ok, data, err) -> {
                    if (!ok) {
                        toast(err);
                        return;
                    }
                    JSONObject user = data.optJSONObject("user");
                    ApiClient.prefs(this).edit()
                        .putString("token", data.optString("token"))
                        .putString("user_name", user != null ? user.optString("name") : "Rep")
                        .putString("user_territory", user != null ? user.optString("territory") : "")
                        .apply();
                    startSupportSignaling();
                    runOnUiThread(this::render);
                });
            } catch (Exception ex) {
                toast(ex.getMessage());
            }
        });
    }

    // ---------------- TODAY (TARGET + ATTENDANCE) ----------------
    void renderToday() {
        String name = ApiClient.prefs(this).getString("user_name", "Field Rep");
        String territory = ApiClient.prefs(this).getString("user_territory", "");

        LinearLayout c1 = card();
        txt(c1, "Welcome, " + name, 19, NAVY, true);
        if (!territory.isEmpty()) txt(c1, "Territory: " + territory, 13, GRAY, false);

        TextView targetTv = txt(c1, "Loading monthly target...", 13, BLUE, true);
        ApiClient.request(this, "GET", "/api/targets", null, (ok, data, err) -> runOnUiThread(() -> {
            if (!ok || data == null) {
                targetTv.setText("Could not load target (" + err + ")");
                return;
            }
            JSONArray arr = data.optJSONArray("targets");
            if (arr != null && arr.length() > 0) {
                JSONObject t = arr.optJSONObject(0);
                targetTv.setText(
                    "Monthly Target (" + t.optString("target_month") + "): ₹" + Math.round(t.optDouble("target_amount")) +
                    "\nCompleted: ₹" + Math.round(t.optDouble("achieved_amount")) + " (" + t.optDouble("completion_pct") + "%)" +
                    "\nRemaining: ₹" + Math.round(t.optDouble("remaining_amount"))
                );
            } else {
                targetTv.setText("No monthly target assigned yet.");
            }
        }));

        LinearLayout c2 = card();
        txt(c2, "Daily Attendance & Live GPS", 17, NAVY, true);
        if (!TrackingService.running) {
            txt(c2, "Take a selfie to mark today's attendance with your GPS location.", 13, GRAY, false);
            selfiePreview = new ImageView(this);
            if (pendingSelfieJpeg != null) {
                selfiePreview.setImageBitmap(BitmapFactory.decodeByteArray(pendingSelfieJpeg, 0, pendingSelfieJpeg.length));
                c2.addView(selfiePreview, new LinearLayout.LayoutParams(dp(120), dp(120)));
            }
            btn(c2, pendingSelfieJpeg == null ? "1. Capture Attendance Selfie" : "Retake Selfie", 0xFFE6EFF2, NAVY, () -> openCamera(REQ_CAM_SELFIE));
            btn(c2, "2. Check In & Start Duty", GREEN, 0xFF04281B, this::doCheckIn);
        } else {
            txt(c2, "You are ON DUTY. Live GPS points are syncing to Admin.", 13, GREEN, true);
            btn(c2, "Check Out (End Duty)", 0xFFFFE4E6, 0xFFBE123C, this::doCheckOut);
        }
    }

    void openCamera(int reqCode) {
        if (checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{Manifest.permission.CAMERA}, reqCode);
            return;
        }
        Intent intent = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
        startActivityForResult(intent, reqCode);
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
            if (visitPreview != null) visitPreview.setImageBitmap(bmp);
        }
    }

    Location bestLocation() {
        if (TrackingService.lastLocation != null) return TrackingService.lastLocation;
        try {
            LocationManager lm = getSystemService(LocationManager.class);
            if (lm == null) return null;
            Location g = lm.getLastKnownLocation(LocationManager.GPS_PROVIDER);
            Location n = lm.getLastKnownLocation(LocationManager.NETWORK_PROVIDER);
            return g != null ? g : n;
        } catch (SecurityException e) {
            return null;
        }
    }

    void ensurePermissionsAndRun(Runnable action) {
        ArrayList<String> needed = new ArrayList<>();
        if (checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED) {
            needed.add(Manifest.permission.ACCESS_FINE_LOCATION);
        }
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            needed.add(Manifest.permission.POST_NOTIFICATIONS);
        }
        if (!needed.isEmpty()) {
            requestPermissions(needed.toArray(new String[0]), REQ_LOC);
            toast("Please grant Location & Notification permissions and tap Check In again.");
            return;
        }
        action.run();
    }

    void doCheckIn() {
        ensurePermissionsAndRun(() -> {
            Location loc = bestLocation();
            Map<String, String> fields = new HashMap<>();
            if (loc != null) {
                fields.put("lat", String.valueOf(loc.getLatitude()));
                fields.put("lon", String.valueOf(loc.getLongitude()));
                fields.put("accuracy", String.valueOf(loc.getAccuracy()));
            }
            ApiClient.uploadMultipart(this, "/api/attendance/check-in", fields, "selfie", pendingSelfieJpeg, "selfie.jpg", (ok, data, err) -> {
                if (!ok) {
                    toast(err);
                    return;
                }
                pendingSelfieJpeg = null;
                startForegroundService(new Intent(this, TrackingService.class));
                toast("Checked in! Live GPS tracking started.");
                runOnUiThread(this::render);
            });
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
                stopService(new Intent(this, TrackingService.class));
                toast(ok ? "Checked out successfully." : err);
                runOnUiThread(this::render);
            });
        } catch (Exception ex) {
            toast(ex.getMessage());
        }
    }

    // ---------------- ROUTE (DAY-WISE) ----------------
    void renderRoute() {
        LinearLayout c = card();
        txt(c, "Today's Assigned Route", 19, NAVY, true);
        TextView status = txt(c, "Loading route plan...", 13, GRAY, false);

        ApiClient.request(this, "GET", "/api/routes/my", null, (ok, data, err) -> runOnUiThread(() -> {
            if (!ok || data == null) {
                status.setText("Error: " + err);
                return;
            }
            JSONArray routes = data.optJSONArray("routes");
            if (routes == null || routes.length() == 0) {
                status.setText("No route plan assigned for today (" + data.optString("date") + ").");
                return;
            }
            status.setText("Date: " + data.optString("date"));
            for (int i = 0; i < routes.length(); i++) {
                JSONObject r = routes.optJSONObject(i);
                LinearLayout rc = card();
                txt(rc, r.optString("title"), 16, BLUE, true);
                if (!r.optString("notes").isEmpty()) txt(rc, r.optString("notes"), 13, GRAY, false);
                JSONArray stops = r.optJSONArray("stops");
                if (stops != null) {
                    for (int j = 0; j < stops.length(); j++) {
                        JSONObject s = stops.optJSONObject(j);
                        String st = s.optString("status");
                        txt(rc, "#" + s.optInt("seq") + " " + s.optString("outlet_name") + " (" + st.toUpperCase() + ")", 14, INK, true);
                        txt(rc, s.optString("outlet_type") + " · " + s.optString("address") + (s.optString("contact_person").isEmpty() ? "" : " · Contact: " + s.optString("contact_person")), 12, GRAY, false);
                        if ("pending".equals(st)) {
                            btn(rc, "Log Visit Here", GREEN, 0xFF04281B, () -> {
                                prefillCompany = s.optString("outlet_name");
                                prefillStopId = s.optString("id");
                                tab = "Log";
                                render();
                            });
                        }
                    }
                }
            }
        }));
    }

    // ---------------- LOG (VISIT / ORDER / PAYMENT) ----------------
    void renderLogMenu() {
        LinearLayout c = card();
        txt(c, "Field Activity Forms", 19, NAVY, true);
        btn(c, "Log Outlet Visit + Store Photo", BLUE, 0xFFFFFFFF, this::renderVisitForm);
        btn(c, "Book Sales Order (Updates Target)", GREEN, 0xFF04281B, this::renderOrderForm);
        btn(c, "Record Payment Collection", 0xFFE6EFF2, NAVY, this::renderPaymentForm);
        if (!prefillCompany.isEmpty()) {
            renderVisitForm();
        }
    }

    void renderVisitForm() {
        body.removeAllViews();
        LinearLayout c = card();
        txt(c, "Log Outlet Visit", 20, NAVY, true);

        EditText comp = input(c, "Company / Store Name", prefillCompany, InputType.TYPE_CLASS_TEXT);
        EditText person = input(c, "Person Met (Name)", "", InputType.TYPE_CLASS_TEXT);
        EditText phone = input(c, "Contact Phone (Optional)", "", InputType.TYPE_CLASS_PHONE);
        EditText cat = input(c, "Category (Pharmacy / Hospital / Distributor)", "Pharmacy", InputType.TYPE_CLASS_TEXT);
        EditText notes = input(c, "Discussion Notes", "", InputType.TYPE_CLASS_TEXT);
        EditText nextDt = input(c, "Next Visit Date (YYYY-MM-DD; optional)", "", InputType.TYPE_CLASS_TEXT);

        visitPreview = new ImageView(this);
        c.addView(visitPreview, new LinearLayout.LayoutParams(dp(120), dp(120)));
        btn(c, "Capture Store / Selfie Photo", 0xFFE6EFF2, NAVY, () -> openCamera(REQ_CAM_VISIT));

        btn(c, "Submit Visit", BLUE, 0xFFFFFFFF, () -> {
            String co = comp.getText().toString().trim();
            String pe = person.getText().toString().trim();
            if (co.isEmpty() || pe.isEmpty()) {
                toast("Company name and Person met are required.");
                return;
            }
            Map<String, String> f = new HashMap<>();
            f.put("company_name", co);
            f.put("person_met", pe);
            f.put("person_phone", phone.getText().toString().trim());
            f.put("category", cat.getText().toString().trim());
            f.put("notes", notes.getText().toString().trim());
            f.put("next_visit_date", nextDt.getText().toString().trim());
            if (!prefillStopId.isEmpty()) f.put("route_stop_id", prefillStopId);
            Location loc = bestLocation();
            if (loc != null) {
                f.put("lat", String.valueOf(loc.getLatitude()));
                f.put("lon", String.valueOf(loc.getLongitude()));
                f.put("accuracy", String.valueOf(loc.getAccuracy()));
            }
            ApiClient.uploadMultipart(this, "/api/visits", f, "photo", pendingVisitJpeg, "visit.jpg", (ok, data, err) -> {
                if (!ok) { toast(err); return; }
                pendingVisitJpeg = null;
                prefillCompany = "";
                prefillStopId = "";
                toast("Visit uploaded to Admin!");
                runOnUiThread(() -> { tab = "Today"; render(); });
            });
        });
        btn(c, "Back", 0xFFFFFFFF, NAVY, this::render);
    }

    void renderOrderForm() {
        body.removeAllViews();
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
                ApiClient.request(this, "POST", "/api/orders", b, (ok, data, err) -> {
                    if (!ok) { toast(err); return; }
                    JSONObject t = data.optJSONObject("target");
                    toast(t != null
                        ? "Order saved! Remaining Target: ₹" + Math.round(t.optDouble("remaining_amount"))
                        : "Order saved!");
                    runOnUiThread(() -> { tab = "Today"; render(); });
                });
            } catch (Exception ex) {
                toast("Check company, SKU, quantity, and price.");
            }
        });
        btn(c, "Back", 0xFFFFFFFF, NAVY, this::render);
    }

    void renderPaymentForm() {
        body.removeAllViews();
        LinearLayout c = card();
        txt(c, "Record Payment Collection", 20, NAVY, true);

        EditText comp = input(c, "Company / Store Name", "", InputType.TYPE_CLASS_TEXT);
        EditText amt = input(c, "Amount Collected (₹)", "", InputType.TYPE_CLASS_NUMBER | InputType.TYPE_NUMBER_FLAG_DECIMAL);
        EditText mode = input(c, "Mode (upi / cash / bank_transfer / cheque)", "upi", InputType.TYPE_CLASS_TEXT);
        EditText ref = input(c, "Reference / UTR Number", "", InputType.TYPE_CLASS_TEXT);
        EditText notes = input(c, "Notes", "", InputType.TYPE_CLASS_TEXT);

        btn(c, "Submit Payment", BLUE, 0xFFFFFFFF, () -> {
            try {
                JSONObject b = new JSONObject()
                    .put("company_name", comp.getText().toString().trim())
                    .put("amount", Double.parseDouble(amt.getText().toString().trim()))
                    .put("mode", mode.getText().toString().trim().toLowerCase())
                    .put("reference_no", ref.getText().toString().trim())
                    .put("notes", notes.getText().toString().trim());
                ApiClient.request(this, "POST", "/api/payments", b, (ok, data, err) -> {
                    if (!ok) { toast(err); return; }
                    toast("Payment recorded!");
                    runOnUiThread(() -> { tab = "Today"; render(); });
                });
            } catch (Exception ex) {
                toast("Check company, amount, and payment mode.");
            }
        });
        btn(c, "Back", 0xFFFFFFFF, NAVY, this::render);
    }

    // ---------------- SETUP ----------------
    void renderSetup() {
        LinearLayout c = card();
        txt(c, "Account & Server Setup", 19, NAVY, true);
        txt(c, "Logged in as: " + ApiClient.prefs(this).getString("user_name", ""), 14, INK, true);
        txt(c, "Device ID: " + SupportForegroundService.deviceId(this) + " · Support: " + (SupportForegroundService.signalingConnected ? "Online" : "Connecting"), 12, GRAY, false);

        EditText urlEd = input(c, "Backend Server URL", ApiClient.baseUrl(this), InputType.TYPE_TEXT_VARIATION_URI);
        btn(c, "Save Server URL", BLUE, 0xFFFFFFFF, () -> {
            ApiClient.prefs(this).edit().putString("base_url", urlEd.getText().toString().trim()).apply();
            startSupportSignaling();
            toast("Server URL updated.");
        });
        btn(c, "Sign Out", 0xFFFFE4E6, 0xFFBE123C, () -> {
            stopService(new Intent(this, TrackingService.class));
            stopService(new Intent(this, SupportForegroundService.class));
            ApiClient.prefs(this).edit().remove("token").apply();
            render();
        });
    }
}
