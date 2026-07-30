#!/usr/bin/env python3
"""ZioUnified Desktop App – single-file server + serial proxy."""

import sys, os, socket, webbrowser, json, threading, atexit
from http.server import HTTPServer, SimpleHTTPRequestHandler
from io import BytesIO

# pyserial (bundled with PyInstaller)
try:
    import serial
    import serial.tools.list_ports
    HAS_SERIAL = True
except ImportError:
    HAS_SERIAL = False

if getattr(sys, "frozen", False) and hasattr(sys, "_MEIPASS"):
    BASE = sys._MEIPASS
else:
    BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
VISUALIZER_DIR = os.path.join(BASE, "Desktop_Visualizer")

# ---- Serial proxy state ----
_serial_port = None
_serial_lock = threading.Lock()
_serial_buffer = []
_serial_reader_thread = None
_serial_running = False

def _serial_reader():
    global _serial_running
    while _serial_running:
        try:
            if _serial_port and _serial_port.is_open:
                data = _serial_port.read(4096)
                if data:
                    with _serial_lock:
                        _serial_buffer.append(data.decode("utf-8", errors="replace"))
            else:
                break
        except Exception:
            break

def _ensure_reader():
    global _serial_reader_thread, _serial_running
    if _serial_reader_thread is None or not _serial_reader_thread.is_alive():
        _serial_running = True
        _serial_reader_thread = threading.Thread(target=_serial_reader, daemon=True)
        _serial_reader_thread.start()

def _close_serial():
    global _serial_port, _serial_running
    _serial_running = False
    with _serial_lock:
        if _serial_port and _serial_port.is_open:
            try:
                _serial_port.close()
            except Exception:
                pass
        _serial_port = None

atexit.register(_close_serial)


# ---- Serial HTTP handlers ----
class CORSRequestHandler(SimpleHTTPRequestHandler):
    def do_GET(self):
        if self.path == "/api/serial/ports":
            self._send_json(self._list_ports())
        elif self.path == "/api/serial/status":
            self._send_json(self._status())
        elif self.path == "/api/serial/read":
            self._send_json(self._read_buffer())
        else:
            super().do_GET()

    def do_POST(self):
        length = int(self.headers.get("Content-Length", 0))
        body = self.rfile.read(length).decode() if length else "{}"
        try:
            data = json.loads(body) if body else {}
        except json.JSONDecodeError:
            data = {}
        if self.path == "/api/serial/connect":
            self._send_json(self._connect(data))
        elif self.path == "/api/serial/send":
            self._send_json(self._send_cmd(data))
        elif self.path == "/api/serial/disconnect":
            self._send_json(self._disconnect())
        else:
            self._send_json({"ok": False, "error": "Unknown endpoint"})

    def do_OPTIONS(self):
        self.send_response(204)
        self._cors_headers()
        self.end_headers()

    # ---- helpers ----
    def _cors_headers(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")

    def _send_json(self, obj, status=200):
        data = json.dumps(obj).encode()
        self.send_response(status)
        self._cors_headers()
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def _list_ports(self):
        if not HAS_SERIAL:
            return {"ok": False, "error": "pyserial not available"}
        ports = []
        for p in serial.tools.list_ports.comports():
            ports.append({"device": p.device, "description": p.description, "hwid": p.hwid})
        return {"ok": True, "ports": ports}

    def _status(self):
        connected = _serial_port is not None and _serial_port.is_open
        return {"ok": True, "connected": connected}

    def _connect(self, data):
        global _serial_port
        _close_serial()
        device = data.get("port", "")
        baud = int(data.get("baud", 250000))
        if not device:
            return {"ok": False, "error": "No port specified"}
        try:
            _serial_port = serial.Serial(device, baud, timeout=0.1)
            _ensure_reader()
            return {"ok": True, "connected": True}
        except Exception as e:
            return {"ok": False, "error": str(e)}

    def _send_cmd(self, data):
        cmd = data.get("cmd", "")
        if not cmd:
            return {"ok": False, "error": "No command"}
        with _serial_lock:
            if not _serial_port or not _serial_port.is_open:
                return {"ok": False, "error": "Not connected"}
            try:
                _serial_port.write((cmd + "\n").encode())
                return {"ok": True}
            except Exception as e:
                return {"ok": False, "error": str(e)}

    def _read_buffer(self):
        with _serial_lock:
            data = "".join(_serial_buffer)
            _serial_buffer.clear()
        return {"ok": True, "data": data}

    def _disconnect(self):
        _close_serial()
        return {"ok": True}

    def log_message(self, fmt, *args):
        pass

    # Serve static files for non-API paths
    def translate_path(self, path):
        return super().translate_path(path)


def find_free_port():
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def main():
    os.chdir(VISUALIZER_DIR)
    port = find_free_port()
    server = HTTPServer(("127.0.0.1", port), CORSRequestHandler)
    url = f"http://127.0.0.1:{port}/index.html"
    print(f"ZioUnified Visualizer running at:")
    print(f"  {url}")
    print(f"Press Ctrl+C to stop.")
    print(f"Serial proxy: {'available (pyserial)' if HAS_SERIAL else 'NOT available (no pyserial)'}")
    webbrowser.open(url)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nShutting down...")
        server.shutdown()


if __name__ == "__main__":
    main()
