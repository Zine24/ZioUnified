# ZiMMU+ZiCAM — Firmware Unificado ESP32-S3

**Una sola placa**: cámara + 4 feeders 28BYJ-48 + WiFi AP + UART con Marlin.

## Compilar / Subir

```powershell
cd firmware\ZiMMU_ESP32
python -m platformio run --target upload --upload-port COM9
```

## PINOUT

### Cámara (FPC — fijo en PCB)

| Pin | GPIO |
|-----|------|
| D0..D7 | 11,9,8,10,12,18,17,16 |
| XCLK | 15 |
| PCLK | 13 |
| VSYNC | 6 |
| HREF | 7 |
| SCCB SDA/SCL | 4,5 |

### ULN2003 → Feeders (EVITAN pines de cámara)

| Feeder | IN1 | IN2 | IN3 | IN4 |
|--------|-----|-----|-----|-----|
| **0**  | 35  | 36  | 37  | 38  |
| **1**  | 39  | 40  | 41  | 42  |
| **2**  | 45  | 46  | 47  | 48  |
| **3**  |  1  |  2  |  3  | 14  |

ULN2003 VCC → fuente externa 5V (NO del ESP32)
ULN2003 GND → GND común

### Marlin (Serial1 — UART independiente)

| ESP32-S3 | → | MKS |
|----------|---|-----|
| TX (GPIO21)|→| RX2 |
| RX (GPIO27)|→| TX2 |
| GND |→| GND |

**¡Cambio importante!** Ahora Marlin va por `Serial1` (GPIO21/27), NO por el Serial USB (GPIO43/44). El USB queda libre para conectar al PC.

### USB al PC

| ESP32-S3 | → | PC |
|----------|---|----|
| GPIO43 (TX) |→| CH343 → USB |
| GPIO44 (RX) |←| CH343 ← USB |

`Serial` a 115200 baud para mensajes debug.
La app desktop se conecta al **WiFi AP** (no al USB) para el stream.

## WiFi AP

- SSID: `ZIOCONTROL`
- Pass: `12345678`
- IP: `192.168.4.1`

## Endpoints HTTP

| Ruta | Descripción |
|------|-------------|
| `/` | Página simple stream + recorder |
| `/desk` | Página completa tipo visualizer |
| `/feeder/status` | Estado feeders (JSON) |
| `/feeder/move?n=0&r=100&a=50` | Mover feeder (retract/avance en steps) |
| `/feeder/swap?n=2` | Smart swap al feeder |
| `/feeder/abort` | Detener movimiento |

Comandos Marlin `T0..T3`, `M953`..`M960` siguen funcionando vía Serial1.

## Calibración

28BYJ-48: 64:1 caja reductora, half-step = 4096 pasos/vuelta del eje.
Ajustar steps/mm en Marlin.
