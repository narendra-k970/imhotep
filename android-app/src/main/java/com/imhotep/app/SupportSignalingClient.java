package com.imhotep.app;

import android.util.Base64;
import org.json.JSONArray;
import org.json.JSONObject;
import javax.net.ssl.SSLSocketFactory;
import java.io.*;
import java.net.Socket;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;

final class SupportSignalingClient {
    interface Listener {
        void onIncomingRequest(JSONObject payload);
        void onSessionEnded(JSONObject payload);
        void onConnectionChanged(boolean connected);
    }

    private final String baseUrl;
    private final String token;
    private final String deviceId;
    private final Listener listener;
    private volatile boolean active = true;
    private Socket socket;
    private OutputStream out;

    SupportSignalingClient(String baseUrl, String token, String deviceId, Listener listener) {
        this.baseUrl = baseUrl;
        this.token = token;
        this.deviceId = deviceId;
        this.listener = listener;
    }

    void start() {
        new Thread(() -> {
            while (active) {
                try {
                    connectOnce();
                } catch (Exception ignored) {
                }
                listener.onConnectionChanged(false);
                if (!active) break;
                try { Thread.sleep(4000); } catch (InterruptedException e) { break; }
            }
        }).start();
    }

    void stop() {
        active = false;
        try { if (socket != null) socket.close(); } catch (Exception ignored) {}
    }

    private void connectOnce() throws Exception {
        URL u = new URL(baseUrl);
        boolean ssl = "https".equalsIgnoreCase(u.getProtocol());
        String host = u.getHost();
        int port = u.getPort() > 0 ? u.getPort() : (ssl ? 443 : 80);

        socket = ssl ? SSLSocketFactory.getDefault().createSocket(host, port) : new Socket(host, port);
        socket.setSoTimeout(45000);
        out = socket.getOutputStream();
        InputStream in = socket.getInputStream();

        byte[] keyBytes = new byte[16];
        new SecureRandom().nextBytes(keyBytes);
        String wsKey = Base64.encodeToString(keyBytes, Base64.NO_WRAP);

        String hostHeader = (u.getPort() > 0) ? (host + ":" + u.getPort()) : host;
        String req = "GET /socket.io/?EIO=4&transport=websocket HTTP/1.1\r\n" +
            "Host: " + hostHeader + "\r\n" +
            "Upgrade: websocket\r\n" +
            "Connection: Upgrade\r\n" +
            "Sec-WebSocket-Key: " + wsKey + "\r\n" +
            "Sec-WebSocket-Version: 13\r\n\r\n";
        out.write(req.getBytes(StandardCharsets.US_ASCII));
        out.flush();

        String statusLine = readHttpLine(in);
        if (statusLine == null || !statusLine.contains("101")) throw new IOException("Handshake failed");
        while (true) {
            String line = readHttpLine(in);
            if (line == null || line.isEmpty()) break;
        }

        while (active) {
            String msg = readWsFrame(in);
            if (msg == null) break;
            if (msg.startsWith("0")) {
                sendWsText("40{\"token\":\"" + token.replace("\"", "") + "\"}");
            } else if (msg.equals("2")) {
                sendWsText("3");
            } else if (msg.startsWith("40")) {
                listener.onConnectionChanged(true);
                sendWsText("42[\"device:join\",{\"device_id\":\"" + deviceId.replace("\"", "") + "\"}]");
            } else if (msg.startsWith("42")) {
                JSONArray arr = new JSONArray(msg.substring(2));
                String ev = arr.optString(0);
                JSONObject data = arr.optJSONObject(1);
                if (data == null) data = new JSONObject();
                if ("support:incoming".equals(ev)) listener.onIncomingRequest(data);
                else if ("support:ended".equals(ev)) listener.onSessionEnded(data);
            }
        }
    }

    private synchronized void sendWsText(String text) throws IOException {
        if (out == null) return;
        byte[] payload = text.getBytes(StandardCharsets.UTF_8);
        ByteArrayOutputStream frame = new ByteArrayOutputStream();
        frame.write(0x81);
        if (payload.length <= 125) {
            frame.write(0x80 | payload.length);
        } else {
            frame.write(0x80 | 126);
            frame.write((payload.length >> 8) & 0xFF);
            frame.write(payload.length & 0xFF);
        }
        byte[] mask = new byte[4];
        new SecureRandom().nextBytes(mask);
        frame.write(mask);
        for (int i = 0; i < payload.length; i++) {
            frame.write(payload[i] ^ mask[i % 4]);
        }
        out.write(frame.toByteArray());
        out.flush();
    }

    private String readHttpLine(InputStream in) throws IOException {
        ByteArrayOutputStream bos = new ByteArrayOutputStream();
        int b;
        while ((b = in.read()) != -1) {
            if (b == '\n') break;
            if (b != '\r') bos.write(b);
        }
        return b == -1 && bos.size() == 0 ? null : bos.toString("ASCII");
    }

    private String readWsFrame(InputStream in) throws IOException {
        int b1 = in.read();
        if (b1 == -1) return null;
        int opcode = b1 & 0x0F;
        int b2 = in.read();
        if (b2 == -1) return null;
        long len = b2 & 0x7F;
        if (len == 126) {
            len = ((in.read() & 0xFF) << 8) | (in.read() & 0xFF);
        } else if (len == 127) {
            len = 0;
            for (int i = 0; i < 8; i++) len = (len << 8) | (in.read() & 0xFF);
        }
        byte[] buf = new byte[(int) len];
        int read = 0;
        while (read < len) {
            int n = in.read(buf, read, (int) len - read);
            if (n == -1) return null;
            read += n;
        }
        if (opcode == 0x8) return null;
        if (opcode == 0x9) return "2";
        return new String(buf, StandardCharsets.UTF_8);
    }
}
