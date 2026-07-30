#include <WiFi.h>
#include "esp_camera.h"
#include "zicam.h"

WiFiServer streamServer(81);
static WiFiClient streamClient;
static const char* kMJPEGHeader =
    "HTTP/1.1 200 OK\r\n"
    "Content-Type: multipart/x-mixed-replace; boundary=frame\r\n\r\n";

void startStreamServer(){
  streamServer.begin();
}

void handleStreamClient(){
  // Accept new client if not already serving
  if (!streamClient || !streamClient.connected()) {
    WiFiClient newClient = streamServer.available();
    if (!newClient) return;
    streamClient = newClient;
    streamClient.print(kMJPEGHeader);
  }

  // Check client still alive before sending frame
  if (!streamClient.connected()) {
    streamClient.stop();
    return;
  }

  camera_fb_t *fb = esp_camera_fb_get();
  if (!fb) return;

  streamClient.printf("--frame\r\nContent-Type: image/jpeg\r\n\r\n");
  streamClient.write(fb->buf, fb->len);
  streamClient.print("\r\n");

  // Feed frame to recorder if active
  recorder_feed_frame(fb);

  esp_camera_fb_return(fb);
}
