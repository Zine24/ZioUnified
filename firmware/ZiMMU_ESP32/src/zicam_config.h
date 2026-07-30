#pragma once

// WiFi / Host mode
// Por defecto el ESP32 actúa como HOST (Access Point).
#ifndef ZICAM_WIFI_MODE_AP
#define ZICAM_WIFI_MODE_AP 1
#endif

// Access Point credentials (hosted by the ESP32)
#ifndef ZICAM_AP_SSID
#define ZICAM_AP_SSID "ZIOCONTROL"
#endif

#ifndef ZICAM_AP_PASS
#define ZICAM_AP_PASS "12345678"
#endif

// (Opcional) STA credentials si cambias ZICAM_WIFI_MODE_AP a 0
#ifndef ZICAM_WIFI_SSID
#define ZICAM_WIFI_SSID "YOUR_WIFI_SSID"
#endif

#ifndef ZICAM_WIFI_PASS
#define ZICAM_WIFI_PASS "YOUR_WIFI_PASS"
#endif

// Recording settings
#ifndef ZICAM_REC_INTERVAL_MS
#define ZICAM_REC_INTERVAL_MS 200  // ~5 FPS
#endif

// ---------------- LEDs (optional) ----------------
// Si tu placa NO tiene estos LEDs, déjalos en -1 (deshabilitado).
// Recomendación (externos con resistencia 220–1k):
// - BLUE  -> GPIO21
// - WHITE -> GPIO20
// - RED   -> GPIO19
#ifndef ZICAM_LED_BLUE_PIN
#define ZICAM_LED_BLUE_PIN -1
#endif

#ifndef ZICAM_LED_WHITE_PIN
#define ZICAM_LED_WHITE_PIN -1
#endif

#ifndef ZICAM_LED_RED_PIN
#define ZICAM_LED_RED_PIN -1
#endif
