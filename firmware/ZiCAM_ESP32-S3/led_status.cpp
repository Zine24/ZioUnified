#include "zicam.h"
#include "zicam_config.h"

static void writePin(int pin, int level) {
  if (pin < 0) return;
  digitalWrite(pin, level);
}

static void allLedsOff() {
  writePin(ZICAM_LED_WHITE_PIN, LOW);
  writePin(ZICAM_LED_BLUE_PIN, LOW);
  writePin(ZICAM_LED_RED_PIN, LOW);
}

void ledInit() {
  if (ZICAM_LED_BLUE_PIN >= 0) pinMode(ZICAM_LED_BLUE_PIN, OUTPUT);
  if (ZICAM_LED_WHITE_PIN >= 0) pinMode(ZICAM_LED_WHITE_PIN, OUTPUT);
  if (ZICAM_LED_RED_PIN >= 0) pinMode(ZICAM_LED_RED_PIN, OUTPUT);
  allLedsOff();
}

void ledStandby() {
  allLedsOff();
}

void ledBusy() {
  allLedsOff();
  writePin(ZICAM_LED_BLUE_PIN, HIGH);
}

void ledOk() {
  allLedsOff();
  writePin(ZICAM_LED_BLUE_PIN, HIGH);
}

void ledError() {
  allLedsOff();
  writePin(ZICAM_LED_RED_PIN, HIGH);
}
