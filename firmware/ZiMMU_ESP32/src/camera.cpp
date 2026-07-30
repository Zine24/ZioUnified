#include "esp_camera.h"
#include "zicam.h"

void initCamera(){
  Serial.println("TEST PSRAM");
  if (psramFound()) {
    Serial.println("PSRAM OK");
  } else {
    Serial.println("PSRAM FAIL — usando DRAM");
  }

  camera_config_t config;

  config.ledc_channel = LEDC_CHANNEL_0;
  config.ledc_timer   = LEDC_TIMER_0;

  config.pin_d0 = 11;
  config.pin_d1 = 9;
  config.pin_d2 = 8;
  config.pin_d3 = 10;
  config.pin_d4 = 12;
  config.pin_d5 = 18;
  config.pin_d6 = 17;
  config.pin_d7 = 16;

  config.pin_xclk = 15;
  config.pin_pclk = 13;
  config.pin_vsync = 6;
  config.pin_href = 7;
  config.pin_sccb_sda = 4;
  config.pin_sccb_scl = 5;

  config.pin_pwdn = -1;
  config.pin_reset = -1;

  config.xclk_freq_hz = 6000000;
  config.pixel_format = PIXFORMAT_JPEG;

  config.frame_size = FRAMESIZE_QVGA;
  config.jpeg_quality = 10;
  config.fb_count = 2;
  config.fb_location = CAMERA_FB_IN_DRAM;
  config.grab_mode = CAMERA_GRAB_WHEN_EMPTY;

  if (esp_camera_init(&config) != ESP_OK) {
    Serial.println("Camera init FAIL");
    ledError();
    return;
  }

  Serial.println("Camera init OK");
  sensor_t *s = esp_camera_sensor_get();
  if (s) {
    Serial.printf("Sensor PID: 0x%x\n", s->id.PID);
    s->set_framesize(s, FRAMESIZE_QVGA);
    s->set_quality(s, 10);
  }
}
