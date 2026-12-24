package com.imhotep.app;

import android.app.*;
import android.content.*;
import android.content.pm.ServiceInfo;
import android.os.*;
import org.json.JSONObject;
import java.util.UUID;

public final class SupportForegroundService extends Service {
    static final String ACTION_START_SIGNALING = "com.imhotep.app.START_SIGNALING";
    static final String ACTION_MEDIA_ACTIVE = "com.imhotep.app.MEDIA_ACTIVE";
    static final String ACTION_MEDIA_STOP = "com.imhotep.app.MEDIA_STOP";
    static final String ACTION_REJECT = "com.imhotep.app.REJECT_SUPPORT";

    static volatile boolean signalingConnected = false;
    static volatile String activeSessionId = null;

    private SupportSignalingClient client;

    static String deviceId(Context ctx) {
        SharedPreferences p = ApiClient.prefs(ctx);
        String id = p.getString("device_id", "");
        if (id.isEmpty()) {
            id = "and-" + UUID.randomUUID().toString().substring(0, 12);
            p.edit().putString("device_id", id).apply();
        }
        return id;
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public void onCreate() {
        super.onCreate();
        NotificationManager nm = getSystemService(NotificationManager.class);
        nm.createNotificationChannel(new NotificationChannel("imhotep_support_standby", "Support Connection", NotificationManager.IMPORTANCE_LOW));
        nm.createNotificationChannel(new NotificationChannel("imhotep_support_call", "Incoming Live Support", NotificationManager.IMPORTANCE_HIGH));
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent != null ? intent.getAction() : ACTION_START_SIGNALING;

        if (ACTION_REJECT.equals(action)) {
            String sid = intent.getStringExtra("session_id");
            getSystemService(NotificationManager.class).cancel(202);
            if (sid != null) {
                try {
                    ApiClient.request(this, "POST", "/api/support/" + sid + "/respond", new JSONObject().put("action", "reject"), (ok, d, e) -> {});
                } catch (Exception ignored) {}
            }
            return START_STICKY;
        }

        if (ACTION_MEDIA_ACTIVE.equals(action)) {
            activeSessionId = intent.getStringExtra("session_id");
            String mediaType = intent.getStringExtra("media_type");
            Notification n = buildActiveMediaNotification(activeSessionId, mediaType);
            if (Build.VERSION.SDK_INT >= 30) {
                int fgsType = "audio".equals(mediaType)
                    ? ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE
                    : (ServiceInfo.FOREGROUND_SERVICE_TYPE_CAMERA | ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE);
                startForeground(201, n, fgsType);
            } else {
                startForeground(201, n);
            }
            return START_STICKY;
        }

        if (ACTION_MEDIA_STOP.equals(action)) {
            String sid = intent != null ? intent.getStringExtra("session_id") : activeSessionId;
            if (sid == null) sid = activeSessionId;
            activeSessionId = null;
            if (sid != null) {
                try {
                    ApiClient.request(this, "POST", "/api/support/" + sid + "/end", new JSONObject().put("reason", "Stopped from notification"), (ok, d, e) -> {});
                } catch (Exception ignored) {}
            }
            sendBroadcast(new Intent("com.imhotep.app.SUPPORT_ENDED").setPackage(getPackageName()));
            startStandbyForeground();
            return START_STICKY;
        }

        startStandbyForeground();
        registerAndConnect();
        return START_STICKY;
    }

    private void startStandbyForeground() {
        PendingIntent open = PendingIntent.getActivity(this, 10, new Intent(this, MainActivity.class), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        Notification n = new Notification.Builder(this, "imhotep_support_standby")
            .setContentTitle("Imhotep Field")
            .setContentText("Connected for live support requests.")
            .setSmallIcon(android.R.drawable.stat_notify_sync)
            .setOngoing(true)
            .setContentIntent(open)
            .build();
        try {
            if (Build.VERSION.SDK_INT >= 30) {
                startForeground(201, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC);
            } else {
                startForeground(201, n);
            }
        } catch (Throwable ignored) {
        }
    }

    private Notification buildActiveMediaNotification(String sessionId, String mediaType) {
        PendingIntent open = PendingIntent.getActivity(this, 11, new Intent(this, SupportCallActivity.class).putExtra("session_id", sessionId).putExtra("media_type", mediaType), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        PendingIntent stop = PendingIntent.getService(this, 12, new Intent(this, SupportForegroundService.class).setAction(ACTION_MEDIA_STOP).putExtra("session_id", sessionId), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        return new Notification.Builder(this, "imhotep_support_call")
            .setContentTitle("Imhotep · Live Support Active")
            .setContentText(("audio".equals(mediaType) ? "Microphone" : "Camera & Microphone") + " live stream active (No recording).")
            .setSmallIcon(android.R.drawable.presence_video_online)
            .setOngoing(true)
            .setContentIntent(open)
            .addAction(new Notification.Action.Builder(null, "Stop Session", stop).build())
            .build();
    }

    private void registerAndConnect() {
        String tok = ApiClient.token(this);
        if (tok.isEmpty()) return;
        String devId = deviceId(this);

        try {
            JSONObject body = new JSONObject()
                .put("device_id", devId)
                .put("device_name", Build.MANUFACTURER + " " + Build.MODEL)
                .put("platform", "Android")
                .put("os_version", Build.VERSION.RELEASE);
            ApiClient.request(this, "POST", "/api/devices/register", body, (ok, data, err) -> {});
        } catch (Exception ignored) {}

        if (client != null) client.stop();
        client = new SupportSignalingClient(ApiClient.baseUrl(this), tok, devId, new SupportSignalingClient.Listener() {
            @Override
            public void onIncomingRequest(JSONObject payload) {
                showIncomingCallNotification(payload);
            }

            @Override
            public void onSessionEnded(JSONObject payload) {
                getSystemService(NotificationManager.class).cancel(202);
                activeSessionId = null;
                sendBroadcast(new Intent("com.imhotep.app.SUPPORT_ENDED").setPackage(getPackageName()));
                startStandbyForeground();
            }

            @Override
            public void onConnectionChanged(boolean connected) {
                signalingConnected = connected;
            }
        });
        client.start();
    }

    private void showIncomingCallNotification(JSONObject payload) {
        String sid = payload.optString("session_id");
        String adminName = payload.optString("admin_name", "Office Admin");
        String mediaType = payload.optString("media_type", "both");

        Intent openIntent = new Intent(this, SupportCallActivity.class)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP)
            .putExtra("session_id", sid)
            .putExtra("admin_name", adminName)
            .putExtra("media_type", mediaType);

        PendingIntent openPi = PendingIntent.getActivity(this, 20, openIntent, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        PendingIntent rejectPi = PendingIntent.getService(
            this, 21,
            new Intent(this, SupportForegroundService.class).setAction(ACTION_REJECT).putExtra("session_id", sid),
            PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT
        );

        Notification n = new Notification.Builder(this, "imhotep_support_call")
            .setContentTitle("Incoming Live Support Request")
            .setContentText(adminName + " requested " + ("audio".equals(mediaType) ? "Audio" : "Video & Audio") + " support. Tap to Accept or Reject.")
            .setSmallIcon(android.R.drawable.sym_call_incoming)
            .setAutoCancel(true)
            .setContentIntent(openPi)
            .setFullScreenIntent(openPi, true)
            .addAction(new Notification.Action.Builder(null, "Review / Accept", openPi).build())
            .addAction(new Notification.Action.Builder(null, "Reject", rejectPi).build())
            .build();

        getSystemService(NotificationManager.class).notify(202, n);
    }

    @Override
    public void onDestroy() {
        if (client != null) client.stop();
        super.onDestroy();
    }
}
