package com.imhotep.app;

import android.app.*;
import android.content.Intent;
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
        NotificationChannel ch = new NotificationChannel("imhotep_duty", "On-Duty Tracking", NotificationManager.IMPORTANCE_LOW);
        getSystemService(NotificationManager.class).createNotificationChannel(ch);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && STOP_ACTION.equals(intent.getAction())) {
            stopTracking();
            return START_NOT_STICKY;
        }
        if (running) return START_STICKY;

        PendingIntent open = PendingIntent.getActivity(
            this, 1, new Intent(this, MainActivity.class),
            PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT
        );
        Notification n = new Notification.Builder(this, "imhotep_duty")
            .setContentTitle("Imhotep · On Duty")
            .setContentText("Live GPS route tracking is active.")
            .setSmallIcon(android.R.drawable.ic_menu_mylocation)
            .setOngoing(true)
            .setContentIntent(open)
            .build();

        startForeground(101, n);
        running = true;

        try {
            lm = getSystemService(LocationManager.class);
            for (String p : new String[]{LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER}) {
                if (lm != null && lm.isProviderEnabled(p)) {
                    Location cached = lm.getLastKnownLocation(p);
                    if (cached != null) lastLocation = cached;
                    lm.requestLocationUpdates(p, 20000L, 25f, this, Looper.getMainLooper());
                }
            }
        } catch (SecurityException ignored) {
        }
        return START_STICKY;
    }

    @Override
    public void onLocationChanged(Location loc) {
        if (!running || loc == null) return;
        lastLocation = loc;
        long now = System.currentTimeMillis();
        if (now - lastSentMs < 20000L) return;
        lastSentMs = now;

        try {
            JSONObject pt = new JSONObject()
                .put("lat", loc.getLatitude())
                .put("lon", loc.getLongitude())
                .put("accuracy", loc.getAccuracy())
                .put("speed", loc.getSpeed())
                .put("recorded_at", now);
            JSONObject body = new JSONObject().put("points", new JSONArray().put(pt));
            ApiClient.request(this, "POST", "/api/tracking/points", body, (ok, data, err) -> {});
        } catch (Exception ignored) {
        }
    }

    private void stopTracking() {
        running = false;
        try {
            if (lm != null) lm.removeUpdates(this);
        } catch (Exception ignored) {}
        stopForeground(STOP_FOREGROUND_REMOVE);
        stopSelf();
    }

    @Override
    public void onDestroy() {
        running = false;
        try {
            if (lm != null) lm.removeUpdates(this);
        } catch (Exception ignored) {}
        super.onDestroy();
    }
}
