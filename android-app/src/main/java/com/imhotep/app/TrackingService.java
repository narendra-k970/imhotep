package com.imhotep.app;

import android.app.*;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.location.*;
import android.os.*;
import org.json.JSONArray;
import org.json.JSONObject;

public final class TrackingService extends Service implements LocationListener {
    static final String STOP_ACTION = "com.imhotep.app.STOP_TRACKING";
    static volatile boolean running = false;
    static volatile Location lastLocation = null;

    private LocationManager lm;
    private long lastSentMs = 0L;

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public void onCreate() {
        super.onCreate();
        try {
            NotificationChannel ch = new NotificationChannel("imhotep_duty", "On-Duty Tracking", NotificationManager.IMPORTANCE_LOW);
            NotificationManager nm = getSystemService(NotificationManager.class);
            if (nm != null) nm.createNotificationChannel(ch);
        } catch (Throwable ignored) {}
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && STOP_ACTION.equals(intent.getAction())) {
            stopTracking();
            return START_NOT_STICKY;
        }
        if (running) return START_STICKY;

        try {
            PendingIntent open = PendingIntent.getActivity(
                this, 1, new Intent(this, MainActivity.class),
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT
            );
            Notification n = new Notification.Builder(this, "imhotep_duty")
                .setContentTitle("Imhotep · On Duty")
                .setContentText("Your shift is currently active.")
                .setSmallIcon(android.R.drawable.ic_menu_mylocation)
                .setOngoing(true)
                .setContentIntent(open)
                .build();

            if (Build.VERSION.SDK_INT >= 30) {
                startForeground(101, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION);
            } else {
                startForeground(101, n);
            }
            running = true;
        } catch (Throwable t) {
            running = false;
            stopSelf();
            return START_NOT_STICKY;
        }

        try {
            lm = getSystemService(LocationManager.class);
            for (String p : new String[]{LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER, LocationManager.PASSIVE_PROVIDER}) {
                if (lm != null && lm.isProviderEnabled(p)) {
                    Location cached = lm.getLastKnownLocation(p);
                    if (cached != null && (lastLocation == null || cached.getTime() > lastLocation.getTime())) {
                        lastLocation = cached;
                    }
                    if (!LocationManager.PASSIVE_PROVIDER.equals(p)) {
                        lm.requestLocationUpdates(p, 15000L, 5f, this, Looper.getMainLooper());
                    }
                }
            }
            if (lastLocation != null) sendPoint(lastLocation);
        } catch (Throwable ignored) {
        }
        return START_STICKY;
    }

    @Override
    public void onLocationChanged(Location loc) {
        if (!running || loc == null) return;
        lastLocation = loc;
        long now = System.currentTimeMillis();
        if (now - lastSentMs < 15000L) return;
        sendPoint(loc);
    }

    static void sendNow(android.content.Context ctx) {
        if (lastLocation == null) return;
        long now = System.currentTimeMillis();
        try {
            String beatId = ApiClient.prefs(ctx).getString("active_route_plan_id", "");
            JSONObject pt = new JSONObject()
                .put("lat", lastLocation.getLatitude())
                .put("lon", lastLocation.getLongitude())
                .put("accuracy", lastLocation.getAccuracy())
                .put("speed", lastLocation.getSpeed())
                .put("recorded_at", now);
            if (!beatId.isEmpty()) pt.put("route_plan_id", beatId);
            JSONObject body = new JSONObject().put("points", new JSONArray().put(pt));
            ApiClient.request(ctx, "POST", "/api/tracking/points", body, (ok, data, err) -> {});
        } catch (Throwable ignored) {}
    }

    private void sendPoint(Location loc) {
        long now = System.currentTimeMillis();
        lastSentMs = now;
        try {
            String beatId = ApiClient.prefs(this).getString("active_route_plan_id", "");
            JSONObject pt = new JSONObject()
                .put("lat", loc.getLatitude())
                .put("lon", loc.getLongitude())
                .put("accuracy", loc.getAccuracy())
                .put("speed", loc.getSpeed())
                .put("recorded_at", now);
            if (!beatId.isEmpty()) pt.put("route_plan_id", beatId);
            JSONObject body = new JSONObject().put("points", new JSONArray().put(pt));
            ApiClient.request(this, "POST", "/api/tracking/points", body, (ok, data, err) -> {});
        } catch (Throwable ignored) {
        }
    }

    private void stopTracking() {
        running = false;
        try {
            if (lm != null) lm.removeUpdates(this);
        } catch (Throwable ignored) {}
        try {
            stopForeground(STOP_FOREGROUND_REMOVE);
        } catch (Throwable ignored) {}
        stopSelf();
    }

    @Override
    public void onDestroy() {
        running = false;
        try {
            if (lm != null) lm.removeUpdates(this);
        } catch (Throwable ignored) {}
        super.onDestroy();
    }
}
