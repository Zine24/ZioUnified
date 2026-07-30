#include "zicam.h"
#include "zicam_config.h"
#include "SD_MMC.h"
#include "esp_camera.h"

bool recording = false;
static bool sd_ok = false;
static String sessionDir;
static uint32_t frameCounter = 0;
static uint32_t lastWriteMs = 0;
static String lastError;
static uint64_t totalBytes = 0;
static uint32_t startMs = 0;
static uint32_t lastFrameMs = 0;
static uint32_t dropped = 0;
static uint32_t written = 0;
static File videoFile;
static String lastVideoPath;

bool initRecorder() {
  if (sd_ok) return true;
  if (!SD_MMC.begin()) {
    lastError = "SD_MMC.begin() failed";
    sd_ok = false;
    return false;
  }
  uint8_t cardType = SD_MMC.cardType();
  if (cardType == CARD_NONE) {
    lastError = "No SD card";
    sd_ok = false;
    return false;
  }
  if (!SD_MMC.exists("/REC")) SD_MMC.mkdir("/REC");
  sd_ok = true;
  lastError = "";
  return true;
}

static String makeSessionDir() {
  char buf[48];
  snprintf(buf, sizeof(buf), "/REC/session_%lu", (unsigned long)millis());
  return String(buf);
}

void startRecording(){
  if (!initRecorder()) {
    recording = false;
    ledError();
    return;
  }
  recording = true;
  ledBusy();
  sessionDir = makeSessionDir();
  SD_MMC.mkdir(sessionDir.c_str());

  lastVideoPath = sessionDir + "/video.mjpeg";
  videoFile = SD_MMC.open(lastVideoPath.c_str(), FILE_WRITE);
  if (!videoFile) {
    lastError = String("open failed: ") + lastVideoPath;
    recording = false;
    ledError();
    return;
  }

  frameCounter = 0;
  totalBytes = 0;
  startMs = millis();
  lastWriteMs = 0;
  lastFrameMs = 0;
  dropped = 0;
  written = 0;
}

void stopRecording(){
  recording = false;
  if (videoFile) {
    videoFile.flush();
    videoFile.close();
  }
  ledStandby();
}

void recorder_feed_frame(const camera_fb_t *fb) {
  if (!recording || !fb) return;
  if (!sd_ok && !initRecorder()) return;

  const uint32_t now = millis();
  if (now - lastWriteMs < (uint32_t)ZICAM_REC_INTERVAL_MS) return;
  lastWriteMs = now;
  lastFrameMs = now;

  if (!videoFile) {
    lastError = "videoFile not open";
    dropped++;
    return;
  }

  size_t n = videoFile.write(fb->buf, fb->len);
  frameCounter++;
  if (n != fb->len) {
    lastError = "short write";
    dropped++;
  } else {
    totalBytes += n;
    written++;
    lastError = "";
  }
}

void handleRecording(){
  if (!recording) return;
  if (!sd_ok && !initRecorder()) return;

  const uint32_t now = millis();
  if (now - lastWriteMs < (uint32_t)ZICAM_REC_INTERVAL_MS) return;

  // Only capture own frame if stream didn't feed us recently
  // (stream feeds frames to recorder via recorder_feed_frame)
  if (now - lastFrameMs < 10) return;

  camera_fb_t *fb = esp_camera_fb_get();
  if (!fb) return;

  recorder_feed_frame(fb);
  esp_camera_fb_return(fb);
}

String recorderStatusJson() {
  uint32_t now = millis();
  uint32_t dur = recording ? (now - startMs) : 0;
  char buf[320];
  snprintf(
      buf,
      sizeof(buf),
      "{\"sd_ok\":%s,\"recording\":%s,\"session\":\"%s\",\"video\":\"%s\",\"written\":%lu,\"dropped\":%lu,"
      "\"bytes\":%llu,\"duration_ms\":%lu,\"last_error\":\"%s\"}",
      sd_ok ? "true" : "false",
      recording ? "true" : "false",
      sessionDir.c_str(),
      lastVideoPath.c_str(),
      (unsigned long)written,
      (unsigned long)dropped,
      (unsigned long long)totalBytes,
      (unsigned long)dur,
      lastError.c_str());
  return String(buf);
}

String recorderLastVideoPath() {
  return lastVideoPath;
}
