#include "zicam.h"
#include "zicam_config.h"

#include <WiFi.h>

void initWiFi() {
  if (ZICAM_WIFI_MODE_AP) {
    WiFi.mode(WIFI_AP);
    bool ok = WiFi.softAP(ZICAM_AP_SSID, ZICAM_AP_PASS);
    Serial.printf("AP start: %s\n", ok ? "OK" : "FAIL");
    Serial.printf("AP SSID: %s\n", ZICAM_AP_SSID);
    Serial.printf("AP PASS: %s\n", ZICAM_AP_PASS);
    Serial.print("AP IP  : ");
    Serial.println(WiFi.softAPIP());
    if (ok) ledOk(); else ledError();
    return;
  }

  WiFi.mode(WIFI_STA);
  WiFi.begin(ZICAM_WIFI_SSID, ZICAM_WIFI_PASS);
  Serial.printf("WiFi connecting to '%s'...\n", ZICAM_WIFI_SSID);

  uint32_t t0 = millis();
  while (WiFi.status() != WL_CONNECTED) {
    delay(250);
    Serial.print(".");
    if (millis() - t0 > 20000) break;
  }
  Serial.println();

  if (WiFi.status() == WL_CONNECTED) {
    Serial.print("WiFi connected: ");
    Serial.println(WiFi.localIP());
    ledOk();
  } else {
    Serial.println("WiFi connect timeout.");
    ledError();
  }
}
