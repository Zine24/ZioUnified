# ZioUnified (ESP32-S3 CAM + Desktop Control)

Esta carpeta unifica:

- **Firmware ESP32-S3 (ZiCAM)**: stream MJPEG + panel web + grabación a microSD
- **Control/visualizador HTML de escritorio** (3 columnas)

## 1) Qué compilar (firmware)

Compila/sube este sketch en Arduino IDE (seleccionando tu board ESP32‑S3):

- `firmware/ZiCAM_ESP32-S3/ZiCAM_ESP32-S3.ino`

### Configuración WiFi
Edita:
- `firmware/ZiCAM_ESP32-S3/zicam_config.h`

Por defecto el firmware levanta un **Access Point**:
- SSID: `ZIOCONTROL`
- Password: `12345678`
- IP típica: `192.168.4.1`

## 2) URLs del sistema (en el ESP32)

Cuando el ESP32 se conecte al WiFi, usa el mismo IP del ESP y estas rutas:

- **Panel / Control**: `http://<ESP_IP>/`
- **Desk (HTML hosted en la placa)**: `http://<ESP_IP>/desk`
- **Stream video (MJPEG)**: `http://<ESP_IP>:81/stream`
- **Grabación**
  - Start: `http://<ESP_IP>/rec/start`
  - Stop: `http://<ESP_IP>/rec/stop`
  - Status (JSON): `http://<ESP_IP>/rec/status`
  - Download (mjpeg): `http://<ESP_IP>/rec/download`
  - List (JSON): `http://<ESP_IP>/rec/list`

### Grabación en microSD
- Se guarda un **archivo único** por sesión: `SD:/REC/session_<millis>/video.mjpeg`
- Formato: **MJPEG elementary stream** (frames JPEG concatenados). Puedes convertir con `ffmpeg -f mjpeg -i video.mjpeg out.mp4`.

## 3) Control HTML de escritorio (layout 3 columnas)

Está aquí:
- `desktop/Desktop_Visualizer/index.html`

### Cómo usarlo
1) Abre `desktop/Desktop_Visualizer/index.html` en tu navegador (Chrome/Edge).
2) En **ESP IP** escribe el IP del ESP32 (ej. `192.168.1.50`) y presiona **Connect**.
3) En la columna central verás el stream y el panel de IMU (placeholders).

Si usas el AP por defecto, el IP suele ser `192.168.4.1`.

> Nota: el visualizador hace `fetch` al ESP. Si tu navegador bloquea `file://` + `fetch` por CORS,
> sirve la carpeta con un server local (ejemplo abajo).

### Server local rápido (opcional)
En PowerShell desde esta carpeta:
- `python -m http.server 8000`
Luego abre:
- `http://localhost:8000/desktop/Desktop_Visualizer/`

## 4) Cableado recomendado (según tu firmware OV3660)

Tu cámara OV3660 ya usa SCCB/I2C en `GPIO4` (SDA) y `GPIO5` (SCL) (ver `camera.cpp`).

### MPU6050 (I2C, compartido con cámara)
- `VCC` -> `3V3`
- `GND` -> `GND`
- `SDA` -> `GPIO4`
- `SCL` -> `GPIO5`
- `AD0` -> `GND` (0x68) o `3V3` (0x69)
- `INT` (opcional) -> GPIO libre

### TFT ST7789 1.54" (SPI)
La cámara ocupa `4,5,6,7,8,9,10,11,12,13,15,16,17,18`, así que evita esos GPIOs para el TFT.
Usa GPIOs libres del header (ejemplo típico):

- `SCK` -> `GPIO21`
- `MOSI` -> `GPIO20`
- `CS` -> `GPIO19`
- `DC` -> `GPIO47`
- `RST` -> `GPIO48`
- `BL` -> `3V3` (o GPIO libre)

## 5) Notas
- Si quieres grabación a `.mjpeg` único o `.avi`, lo adaptamos.
- Para integrar TFT+MPU6050 dentro de este mismo firmware, dime qué librería prefieres (LovyanGFX / TFT_eSPI) y confirmo que esos pines están libres en tu placa.

## LEDs (opcional)
El firmware ya no asume `LED_BLUE/LED_WHITE/LED_RED` (porque muchas placas no los declaran).
Configura pines en:
- `firmware/ZiCAM_ESP32-S3/zicam_config.h`

Recomendación (LEDs externos con resistencia 220–1k a GND):
- Blue: `GPIO21`
- White: `GPIO20`
- Red: `GPIO19`
