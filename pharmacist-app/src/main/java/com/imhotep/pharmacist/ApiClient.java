package com.imhotep.pharmacist;

import android.content.Context;
import android.content.SharedPreferences;
import org.json.JSONObject;
import java.io.*;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

final class ApiClient {
    static final ExecutorService IO = Executors.newCachedThreadPool();
    static final String LIVE_BASE_URL = "https://imhotep-field-platform.onrender.com";

    interface Callback {
        void onResult(boolean ok, JSONObject data, String error);
    }

    static SharedPreferences prefs(Context ctx) {
        return ctx.getApplicationContext().getSharedPreferences("imhotep_pharmacist", Context.MODE_PRIVATE);
    }

    static String baseUrl(Context ctx) {
        return LIVE_BASE_URL;
    }

    static String token(Context ctx) {
        return prefs(ctx).getString("token", "");
    }

    static void request(Context ctx, String method, String path, JSONObject body, Callback cb) {
        IO.execute(() -> {
            HttpURLConnection conn = null;
            try {
                URL url = new URL(baseUrl(ctx) + path);
                conn = (HttpURLConnection) url.openConnection();
                conn.setRequestMethod(method);
                conn.setConnectTimeout(45000);
                conn.setReadTimeout(45000);
                String tok = token(ctx);
                if (!tok.isEmpty()) conn.setRequestProperty("Authorization", "Bearer " + tok);
                if (body != null) {
                    conn.setRequestProperty("Content-Type", "application/json");
                    conn.setDoOutput(true);
                    try (OutputStream os = conn.getOutputStream()) {
                        os.write(body.toString().getBytes(StandardCharsets.UTF_8));
                    }
                }
                int code = conn.getResponseCode();
                InputStream is = code >= 200 && code < 300 ? conn.getInputStream() : conn.getErrorStream();
                String raw = readAll(is);
                JSONObject json = raw.isEmpty() ? new JSONObject() : new JSONObject(raw);
                if (code >= 200 && code < 300) {
                    cb.onResult(true, json, null);
                } else {
                    if (code == 401 && !"/api/auth/login".equals(path)) {
                        prefs(ctx).edit().remove("token").apply();
                    }
                    cb.onResult(false, json, json.optString("error", "Server error " + code));
                }
            } catch (Exception ex) {
                cb.onResult(false, null, "Network error: " + ex.getMessage());
            } finally {
                if (conn != null) conn.disconnect();
            }
        });
    }

    static void uploadMultipart(Context ctx, String path, Map<String, String> fields, String fileField, byte[] jpegBytes, String fileName, Callback cb) {
        IO.execute(() -> {
            HttpURLConnection conn = null;
            String boundary = "----ImhotepPharm" + System.currentTimeMillis();
            try {
                URL url = new URL(baseUrl(ctx) + path);
                conn = (HttpURLConnection) url.openConnection();
                conn.setRequestMethod("POST");
                conn.setConnectTimeout(45000);
                conn.setReadTimeout(45000);
                conn.setDoOutput(true);
                String tok = token(ctx);
                if (!tok.isEmpty()) conn.setRequestProperty("Authorization", "Bearer " + tok);
                conn.setRequestProperty("Content-Type", "multipart/form-data; boundary=" + boundary);

                try (DataOutputStream out = new DataOutputStream(conn.getOutputStream())) {
                    for (Map.Entry<String, String> entry : fields.entrySet()) {
                        out.writeBytes("--" + boundary + "\r\n");
                        out.writeBytes("Content-Disposition: form-data; name=\"" + entry.getKey() + "\"\r\n\r\n");
                        out.write(entry.getValue().getBytes(StandardCharsets.UTF_8));
                        out.writeBytes("\r\n");
                    }
                    if (jpegBytes != null && jpegBytes.length > 0) {
                        out.writeBytes("--" + boundary + "\r\n");
                        out.writeBytes("Content-Disposition: form-data; name=\"" + fileField + "\"; filename=\"" + fileName + "\"\r\n");
                        out.writeBytes("Content-Type: image/jpeg\r\n\r\n");
                        out.write(jpegBytes);
                        out.writeBytes("\r\n");
                    }
                    out.writeBytes("--" + boundary + "--\r\n");
                    out.flush();
                }

                int code = conn.getResponseCode();
                InputStream is = code >= 200 && code < 300 ? conn.getInputStream() : conn.getErrorStream();
                String raw = readAll(is);
                JSONObject json = raw.isEmpty() ? new JSONObject() : new JSONObject(raw);
                if (code >= 200 && code < 300) {
                    cb.onResult(true, json, null);
                } else {
                    if (code == 401) {
                        prefs(ctx).edit().remove("token").apply();
                    }
                    cb.onResult(false, json, json.optString("error", "Upload failed " + code));
                }
            } catch (Exception ex) {
                cb.onResult(false, null, "Upload error: " + ex.getMessage());
            } finally {
                if (conn != null) conn.disconnect();
            }
        });
    }

    private static String readAll(InputStream is) throws IOException {
        if (is == null) return "";
        ByteArrayOutputStream bos = new ByteArrayOutputStream();
        byte[] buf = new byte[2048];
        int n;
        while ((n = is.read(buf)) != -1) bos.write(buf, 0, n);
        return bos.toString("UTF-8");
    }
}
