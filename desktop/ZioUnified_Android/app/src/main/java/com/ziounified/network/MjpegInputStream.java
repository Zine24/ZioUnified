package com.ziounified.network;

import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.Rect;
import android.os.Handler;
import android.view.SurfaceHolder;
import android.view.SurfaceView;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;

public class MjpegInputStream {

    public interface StreamCallback {
        void onConnected();
        void onDisconnected();
    }

    private final String url;
    private final SurfaceView surfaceView;
    private final Handler uiHandler;
    private final StreamCallback callback;
    private volatile boolean running = true;
    private Bitmap currentFrame = null;
    private final Paint paint = new Paint();

    public MjpegInputStream(String url, SurfaceView surfaceView, Handler uiHandler, StreamCallback callback) {
        this.url = url;
        this.surfaceView = surfaceView;
        this.uiHandler = uiHandler;
        this.callback = callback;
    }

    public void run() {
        while (running) {
            try {
                HttpURLConnection conn = (HttpURLConnection) new URL(url).openConnection();
                conn.setConnectTimeout(5000);
                conn.setReadTimeout(10000);
                conn.connect();

                int responseCode = conn.getResponseCode();
                if (responseCode != 200) {
                    Thread.sleep(2000);
                    continue;
                }

                uiHandler.post(new Runnable() {
                    @Override
                    public void run() {
                        callback.onConnected();
                    }
                });

                BufferedInputStream bis = new BufferedInputStream(conn.getInputStream(), 8192);
                ByteArrayOutputStream jpegBuffer = new ByteArrayOutputStream(65536);

                boolean inFrame = false;
                int match = 0;
                byte[] boundaryStart = "\r\n\r\n".getBytes();

                while (running) {
                    int b = bis.read();
                    if (b < 0) break;

                    if (!inFrame) {
                        jpegBuffer.write(b);
                        if (b == boundaryStart[match]) {
                            match++;
                            if (match == boundaryStart.length) {
                                jpegBuffer.reset();
                                inFrame = true;
                                match = 0;
                            }
                        } else {
                            match = 0;
                        }
                    } else {
                        jpegBuffer.write(b);
                        if (jpegBuffer.size() > 4) {
                            byte[] data = jpegBuffer.toByteArray();
                            int len = data.length;
                            if (data[len - 2] == (byte) 0xFF && data[len - 1] == (byte) 0xD9) {
                                final Bitmap frame = BitmapFactory.decodeByteArray(data, 0, len);
                                if (frame != null) {
                                    currentFrame = frame;
                                    uiHandler.post(new Runnable() {
                                        @Override
                                        public void run() {
                                            drawFrame(frame);
                                        }
                                    });
                                }
                                jpegBuffer.reset();
                                inFrame = false;
                            }
                        }
                    }
                }

                bis.close();
                conn.disconnect();

                uiHandler.post(new Runnable() {
                    @Override
                    public void run() {
                        callback.onDisconnected();
                    }
                });

            } catch (Exception e) {
                if (!running) break;
                try { Thread.sleep(2000); } catch (InterruptedException ie) { break; }
            }
        }
    }

    private void drawFrame(Bitmap frame) {
        SurfaceHolder holder = surfaceView.getHolder();
        if (holder == null) return;
        Canvas canvas = holder.lockCanvas();
        if (canvas == null) return;
        try {
            Rect src = new Rect(0, 0, frame.getWidth(), frame.getHeight());
            Rect dst = new Rect(0, 0, canvas.getWidth(), canvas.getHeight());
            canvas.drawBitmap(frame, src, dst, paint);
        } finally {
            holder.unlockCanvasAndPost(canvas);
        }
    }

    public void stop() {
        running = false;
    }
}
