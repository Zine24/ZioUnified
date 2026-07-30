#include <AccelStepper.h>
#include "zicam.h"

// ===================== FEEDER CONFIG =====================
static constexpr uint8_t FEEDER_COUNT = 4;
// Pines libres de cámara (cámara usa: 4-13,15-18)
static constexpr uint8_t F0_PINS[] = {35,36,37,38};
static constexpr uint8_t F1_PINS[] = {39,40,41,42};
static constexpr uint8_t F2_PINS[] = {45,46,47,48};
static constexpr uint8_t F3_PINS[] = { 1, 2, 3,14};
// Serial1 para Marlin (no conflict con cámara)
static constexpr int8_t MARLIN_TX = 21;
static constexpr int8_t MARLIN_RX = 27;
static constexpr uint32_t MARLIN_BAUD = 250000;

// ===================== PROTOCOLO BINARIO ZiMMU =====================
static constexpr uint8_t START_BYTE    = 0xAA;
static constexpr uint8_t PROTO_VERSION = 0x01;
static constexpr uint8_t MAX_PAYLOAD   = 24;

enum Command : uint8_t {
  CMD_NOP        = 0x00,
  CMD_SWAP       = 0x02,
  CMD_STATUS     = 0x03,
  CMD_ABORT      = 0x04,
  CMD_SET_CONFIG = 0x05,
  CMD_MOVE       = 0x06
};

enum Response : uint8_t {
  RSP_ACK    = 0x80,
  RSP_ERROR  = 0x81,
  RSP_STATUS = 0x82
};

enum ErrorCode : uint8_t {
  ERR_NONE       = 0x00,
  ERR_BUSY       = 0x01,
  ERR_BAD_FEEDER = 0x02,
  ERR_BAD_CRC    = 0x03,
  ERR_BAD_PACKET = 0x04
};

struct PacketHeader {
  uint8_t start;
  uint8_t version;
  uint8_t seq;
  uint8_t cmd;
  uint8_t feeder;
  uint8_t len;
};

struct ConfigPayload {
  float lag_mm;
  float residual_mm;
  float transition_mm;
  float pressure_factor;
};

struct MovePayload {
  int32_t retract_steps;
  int32_t advance_steps;
};

struct StatusPayload {
  uint8_t state;
  uint8_t error;
  uint8_t active_feeder;
  uint8_t reserved;
};

enum ParseState : uint8_t {
  WAIT_START,
  READ_HEADER,
  READ_PAYLOAD,
  READ_CRC_0,
  READ_CRC_1
};

ConfigPayload node_config = {200.0f, 18.0f, 5.0f, 1.12f};

AccelStepper feeders[FEEDER_COUNT] = {
  AccelStepper(AccelStepper::HALF4WIRE, F0_PINS[0],F0_PINS[1],F0_PINS[2],F0_PINS[3]),
  AccelStepper(AccelStepper::HALF4WIRE, F1_PINS[0],F1_PINS[1],F1_PINS[2],F1_PINS[3]),
  AccelStepper(AccelStepper::HALF4WIRE, F2_PINS[0],F2_PINS[1],F2_PINS[2],F2_PINS[3]),
  AccelStepper(AccelStepper::HALF4WIRE, F3_PINS[0],F3_PINS[1],F3_PINS[2],F3_PINS[3])
};

PacketHeader rx_header {};
uint8_t rx_payload[MAX_PAYLOAD] {};
uint8_t header_index = 0;
uint8_t payload_index = 0;
uint16_t rx_crc = 0;
ParseState parse_state = WAIT_START;

bool motion_active = false;
bool phase_advance = false;
int32_t queued_advance_steps = 0;
uint8_t active_feeder = 0;
uint8_t last_error = ERR_NONE;
uint8_t active_motion_seq = 0;

static AccelStepper& active_feeder_stepper() {
  return feeders[active_feeder < FEEDER_COUNT ? active_feeder : 0];
}

// ===================== CRC16-CCITT =====================
static uint16_t crc16_update(uint16_t crc, const uint8_t data) {
  crc ^= uint16_t(data) << 8;
  for (uint8_t i = 0; i < 8; ++i)
    crc = (crc & 0x8000) ? (crc << 1) ^ 0x1021 : (crc << 1);
  return crc;
}

static uint16_t crc16_buf(const uint8_t *data, const uint8_t len) {
  uint16_t crc = 0xFFFF;
  for (uint8_t i = 0; i < len; ++i) crc = crc16_update(crc, data[i]);
  return crc;
}

static void parser_reset() {
  parse_state = WAIT_START;
  header_index = 0;
  payload_index = 0;
  rx_crc = 0;
}

static void send_frame(const uint8_t seq, const uint8_t cmd, const uint8_t feeder,
                        const void *payload, const uint8_t len) {
  PacketHeader h { START_BYTE, PROTO_VERSION, seq, cmd, feeder, len };
  uint16_t crc = crc16_buf(reinterpret_cast<const uint8_t*>(&h), sizeof(h));
  const uint8_t *data = reinterpret_cast<const uint8_t*>(payload);
  for (uint8_t i = 0; i < len; ++i) crc = crc16_update(crc, data[i]);
  // Marlin protocol runs on Serial1
  Serial1.write(reinterpret_cast<const uint8_t*>(&h), sizeof(h));
  if (len) Serial1.write(data, len);
  Serial1.write(uint8_t(crc & 0xFF));
  Serial1.write(uint8_t(crc >> 8));
}

static void send_ack(const uint8_t seq) {
  send_frame(seq, RSP_ACK, active_feeder, nullptr, 0);
}

static void send_error(const uint8_t seq, const uint8_t err) {
  send_frame(seq, RSP_ERROR, active_feeder, &err, 1);
}

static void send_status(const uint8_t seq) {
  StatusPayload payload {
    uint8_t(motion_active ? 1 : 0),
    last_error,
    active_feeder,
    0
  };
  send_frame(seq, RSP_STATUS, active_feeder, &payload, sizeof(payload));
}

static void abort_motion() {
  active_feeder_stepper().stop();
  queued_advance_steps = 0;
  phase_advance = false;
  motion_active = false;
  if (active_motion_seq) { send_ack(active_motion_seq); active_motion_seq = 0; }
}

static void begin_motion(const uint8_t seq, const uint8_t feeder,
                          const int32_t retract_steps, const int32_t advance_steps) {
  if (feeder >= FEEDER_COUNT) {
    last_error = ERR_BAD_FEEDER;
    send_error(seq, ERR_BAD_FEEDER);
    return;
  }
  if (motion_active) {
    send_error(seq, ERR_BUSY);
    return;
  }
  active_feeder = feeder;
  active_motion_seq = seq;
  queued_advance_steps = advance_steps;
  phase_advance = false;
  motion_active = true;
  active_feeder_stepper().setCurrentPosition(0);
  active_feeder_stepper().move(-retract_steps);
}

static void handle_packet() {
  const uint16_t crc = [&]() {
    uint16_t value = crc16_buf(reinterpret_cast<const uint8_t*>(&rx_header), sizeof(rx_header));
    for (uint8_t i = 0; i < rx_header.len; ++i)
      value = crc16_update(value, rx_payload[i]);
    return value;
  }();
  if (crc != rx_crc) { last_error = ERR_BAD_CRC; send_error(rx_header.seq, ERR_BAD_CRC); return; }
  switch (rx_header.cmd) {
    case CMD_SWAP:
      if (rx_header.len != sizeof(MovePayload)) { last_error = ERR_BAD_PACKET; send_error(rx_header.seq, ERR_BAD_PACKET); break; }
      begin_motion(rx_header.seq, rx_header.feeder,
                   reinterpret_cast<MovePayload*>(rx_payload)->retract_steps,
                   reinterpret_cast<MovePayload*>(rx_payload)->advance_steps);
      break;
    case CMD_MOVE:
      if (rx_header.len != sizeof(MovePayload)) { last_error = ERR_BAD_PACKET; send_error(rx_header.seq, ERR_BAD_PACKET); break; }
      begin_motion(rx_header.seq, rx_header.feeder,
                   reinterpret_cast<MovePayload*>(rx_payload)->retract_steps,
                   reinterpret_cast<MovePayload*>(rx_payload)->advance_steps);
      break;
    case CMD_STATUS: send_status(rx_header.seq); break;
    case CMD_ABORT:  abort_motion(); send_ack(rx_header.seq); break;
    case CMD_SET_CONFIG:
      if (rx_header.len == sizeof(ConfigPayload)) node_config = *reinterpret_cast<ConfigPayload*>(rx_payload);
      send_ack(rx_header.seq);
      break;
    default: send_error(rx_header.seq, ERR_BAD_PACKET); break;
  }
}

static void poll_serial() {
  while (Serial1.available()) {
    const uint8_t ch = uint8_t(Serial1.read());
    switch (parse_state) {
      case WAIT_START:
        if (ch == START_BYTE) { rx_header.start = ch; header_index = 1; parse_state = READ_HEADER; }
        break;
      case READ_HEADER:
        reinterpret_cast<uint8_t*>(&rx_header)[header_index++] = ch;
        if (header_index >= sizeof(PacketHeader)) {
          if (rx_header.version != PROTO_VERSION || rx_header.len > MAX_PAYLOAD) parser_reset();
          else { payload_index = 0; parse_state = rx_header.len ? READ_PAYLOAD : READ_CRC_0; }
        }
        break;
      case READ_PAYLOAD: rx_payload[payload_index++] = ch; if (payload_index >= rx_header.len) parse_state = READ_CRC_0; break;
      case READ_CRC_0: rx_crc = ch; parse_state = READ_CRC_1; break;
      case READ_CRC_1: rx_crc |= uint16_t(ch) << 8; handle_packet(); parser_reset(); break;
    }
  }
}

static void service_motion() {
  for (uint8_t i = 0; i < FEEDER_COUNT; ++i) feeders[i].run();
  if (!motion_active) return;
  AccelStepper &ext = active_feeder_stepper();
  if (!phase_advance && ext.distanceToGo() == 0) { phase_advance = true; ext.move(queued_advance_steps); queued_advance_steps = 0; return; }
  if (phase_advance && ext.distanceToGo() == 0) { motion_active = false; phase_advance = false; send_ack(active_motion_seq); active_motion_seq = 0; }
}

// ===================== API pública para server.cpp =====================
String feederStatusJson() {
  char buf[256];
  snprintf(buf, sizeof(buf),
    "{\"motion_active\":%s,\"active_feeder\":%u,\"last_error\":%u}",
    motion_active ? "true" : "false", (unsigned)active_feeder, (unsigned)last_error);
  return String(buf);
}

bool feederMove(uint8_t n, int32_t retract, int32_t advance) {
  if (n >= FEEDER_COUNT || motion_active) return false;
  begin_motion(0, n, retract, advance);
  return true;
}

bool feederSwap(uint8_t n) {
  return feederMove(n, 200, 200);
}

void feederAbort() {
  abort_motion();
}

// ===================== SETUP / LOOP =====================

void setup() {
  Serial.begin(250000);
  ledInit(); ledStandby();

  initCamera();
  initWiFi();
  initRecorder();
  initServer();
  startStreamServer();

  for (uint8_t i = 0; i < FEEDER_COUNT; ++i) {
    feeders[i].setMaxSpeed(800);
    feeders[i].setAcceleration(400);
  }

  Serial1.begin(MARLIN_BAUD, SERIAL_8N1, MARLIN_RX, MARLIN_TX);
  Serial.println("ZiMMU+ZiCAM ready");
  ledOk();
}

void loop() {
  handleServer();
  handleStreamClient();
  handleRecording();
  poll_serial();
  service_motion();
}
