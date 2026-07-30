#include "zicam.h"

void setup(){
  Serial.begin(115200);

  ledInit();
  ledStandby();

  initCamera();
  initWiFi();

  initRecorder();
  initServer();
  startStreamServer();
}

void loop(){
  handleServer();
  handleStreamClient();
  handleRecording();
}
