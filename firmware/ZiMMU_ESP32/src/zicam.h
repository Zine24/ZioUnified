#pragma once

#include <Arduino.h>
#include "esp_camera.h"

// led_status.cpp
void ledInit();
void ledStandby();
void ledBusy();
void ledOk();
void ledError();

// camera.cpp
void initCamera();

// wifi.cpp
void initWiFi();

// server.cpp
void initServer();
void handleServer();

// stream.cpp
void startStreamServer();
void handleStreamClient();

// recorder.cpp
bool initRecorder();
void startRecording();
void stopRecording();
void handleRecording();
void recorder_feed_frame(const camera_fb_t *fb);
String recorderStatusJson();
String recorderLastVideoPath();

// feeders (main.cpp)
String feederStatusJson();
bool feederMove(uint8_t n, int32_t retract, int32_t advance);
bool feederSwap(uint8_t n);
void feederAbort();
