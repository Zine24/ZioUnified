#include <AccelStepper.h>

// Default mapping for a CNC Shield style 4-driver carrier on an Uno-class MCU.
// Adjust these pins to match your exact shield revision and wiring.
static constexpr uint8_t E0_STEP_PIN = 2;
static constexpr uint8_t E0_DIR_PIN  = 5;
static constexpr uint8_t E1_STEP_PIN = 3;
static constexpr uint8_t E1_DIR_PIN  = 6;
static constexpr uint8_t E2_STEP_PIN = 4;
static constexpr uint8_t E2_DIR_PIN  = 7;
static constexpr uint8_t E3_STEP_PIN = 12;
static constexpr uint8_t E3_DIR_PIN  = 11;
static constexpr uint8_t EN_PIN      = 8;
static constexpr uint8_t FEEDER_COUNT = 4;

static constexpr uint8_t START_BYTE = 0xAA;
static constexpr uint8_t PROTO_VERSION = 0x01;
static constexpr uint8_t MAX_PAYLOAD = 24;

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

struct SwapPayload {
  int32_t retract_steps;
  int32_t advance_steps;
  ConfigPayload config;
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

ConfigPayload node_config = { 200.0f, 18.0f, 5.0f, 1.12f };

AccelStepper feeders[FEEDER_COUNT] = {
  AccelStepper(AccelStepper::DRIVER, E0_STEP_PIN, E0_DIR_PIN),
  AccelStepper(AccelStepper::DRIVER, E1_STEP_PIN, E1_DIR_PIN),
  AccelStepper(AccelStepper::DRIVER, E2_STEP_PIN, E2_DIR_PIN),
  AccelStepper(AccelStepper::DRIVER, E3_STEP_PIN, E3_DIR_PIN)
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

AccelStepper& active_feeder_stepper() {
  return feeders[active_feeder < FEEDER_COUNT ? active_feeder : 0];
}

uint16_t crc16_update(uint16_t crc, const uint8_t data) {
  crc ^= uint16_t(data) << 8;
  for (uint8_t i = 0; i < 8; ++i)
    crc = (crc & 0x8000) ? (crc << 1) ^ 0x1021 : (crc << 1);
  return crc;
}

uint16_t crc16_buf(const uint8_t *data, const uint8_t len) {
  uint16_t crc = 0xFFFF;
  for (uint8_t i = 0; i < len; ++i) crc = crc16_update(crc, data[i]);
  return crc;
}

void parser_reset() {
  parse_state = WAIT_START;
  header_index = 0;
  payload_index = 0;
  rx_crc = 0;
}

void send_frame(const uint8_t seq, const uint8_t cmd, const uint8_t feeder, const void *payload, const uint8_t len) {
  PacketHeader h { START_BYTE, PROTO_VERSION, seq, cmd, feeder, len };
  uint16_t crc = crc16_buf(reinterpret_cast<const uint8_t*>(&h), sizeof(h));
  const uint8_t *data = reinterpret_cast<const uint8_t*>(payload);
  for (uint8_t i = 0; i < len; ++i) crc = crc16_update(crc, data[i]);

  Serial.write(reinterpret_cast<const uint8_t*>(&h), sizeof(h));
  if (len) Serial.write(data, len);
  Serial.write(uint8_t(crc & 0xFF));
  Serial.write(uint8_t(crc >> 8));
}

void send_ack(const uint8_t seq) {
  send_frame(seq, RSP_ACK, active_feeder, nullptr, 0);
}

void send_error(const uint8_t seq, const uint8_t err) {
  send_frame(seq, RSP_ERROR, active_feeder, &err, 1);
}

void send_status(const uint8_t seq) {
  StatusPayload payload {
    uint8_t(motion_active ? 1 : 0),
    last_error,
    active_feeder,
    0
  };
  send_frame(seq, RSP_STATUS, active_feeder, &payload, sizeof(payload));
}

void abort_motion() {
  active_feeder_stepper().stop();
  queued_advance_steps = 0;
  phase_advance = false;
  motion_active = false;
  active_motion_seq = 0;
}

void begin_motion(const uint8_t seq, const uint8_t feeder, const int32_t retract_steps, const int32_t advance_steps) {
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

void begin_swap(const uint8_t seq, const uint8_t feeder, const SwapPayload &swap) {
  begin_motion(seq, feeder, swap.retract_steps, swap.advance_steps);
}

void begin_move(const uint8_t seq, const uint8_t feeder, const MovePayload &move) {
  begin_motion(seq, feeder, move.retract_steps, move.advance_steps);
}

void handle_packet() {
  const uint16_t crc = [&]() {
    uint16_t value = crc16_buf(reinterpret_cast<const uint8_t*>(&rx_header), sizeof(rx_header));
    for (uint8_t i = 0; i < rx_header.len; ++i) value = crc16_update(value, rx_payload[i]);
    return value;
  }();

  if (crc != rx_crc) {
    last_error = ERR_BAD_CRC;
    send_error(rx_header.seq, ERR_BAD_CRC);
    return;
  }

  switch (rx_header.cmd) {
    case CMD_SWAP:
      if (rx_header.len != sizeof(SwapPayload)) {
        last_error = ERR_BAD_PACKET;
        send_error(rx_header.seq, ERR_BAD_PACKET);
        break;
      }
      begin_swap(rx_header.seq, rx_header.feeder, *reinterpret_cast<SwapPayload*>(rx_payload));
      break;

    case CMD_MOVE:
      if (rx_header.len != sizeof(MovePayload)) {
        last_error = ERR_BAD_PACKET;
        send_error(rx_header.seq, ERR_BAD_PACKET);
        break;
      }
      begin_move(rx_header.seq, rx_header.feeder, *reinterpret_cast<MovePayload*>(rx_payload));
      break;

    case CMD_STATUS:
      send_status(rx_header.seq);
      break;

    case CMD_ABORT:
      abort_motion();
      send_ack(rx_header.seq);
      break;

    case CMD_SET_CONFIG:
      if (rx_header.len == sizeof(ConfigPayload)) {
        node_config = *reinterpret_cast<ConfigPayload*>(rx_payload);
      }
      send_ack(rx_header.seq);
      break;

    default:
      send_error(rx_header.seq, ERR_BAD_PACKET);
      break;
  }
}

void poll_serial() {
  while (Serial.available()) {
    const uint8_t ch = uint8_t(Serial.read());

    switch (parse_state) {
      case WAIT_START:
        if (ch == START_BYTE) {
          rx_header.start = ch;
          header_index = 1;
          parse_state = READ_HEADER;
        }
        break;

      case READ_HEADER:
        reinterpret_cast<uint8_t*>(&rx_header)[header_index++] = ch;
        if (header_index >= sizeof(PacketHeader)) {
          if (rx_header.version != PROTO_VERSION || rx_header.len > MAX_PAYLOAD) {
            parser_reset();
          }
          else {
            payload_index = 0;
            parse_state = rx_header.len ? READ_PAYLOAD : READ_CRC_0;
          }
        }
        break;

      case READ_PAYLOAD:
        rx_payload[payload_index++] = ch;
        if (payload_index >= rx_header.len) parse_state = READ_CRC_0;
        break;

      case READ_CRC_0:
        rx_crc = ch;
        parse_state = READ_CRC_1;
        break;

      case READ_CRC_1:
        rx_crc |= uint16_t(ch) << 8;
        handle_packet();
        parser_reset();
        break;
    }
  }
}

void service_motion() {
  for (uint8_t i = 0; i < FEEDER_COUNT; ++i) feeders[i].run();

  if (!motion_active) return;

  AccelStepper &ext = active_feeder_stepper();

  if (!phase_advance && ext.distanceToGo() == 0) {
    phase_advance = true;
    ext.move(queued_advance_steps);
    queued_advance_steps = 0;
    return;
  }

  if (phase_advance && ext.distanceToGo() == 0) {
    motion_active = false;
    phase_advance = false;
    send_ack(active_motion_seq);
    active_motion_seq = 0;
  }
}

void setup() {
  pinMode(EN_PIN, OUTPUT);
  digitalWrite(EN_PIN, LOW);

  Serial.begin(250000);
  for (uint8_t i = 0; i < FEEDER_COUNT; ++i) {
    feeders[i].setMaxSpeed(500);
    feeders[i].setAcceleration(120);
  }
}

void loop() {
  poll_serial();
  service_motion();
}
