"""
Serial-to-TCP bridge for ZioUnified Android app.
Run this on the laptop that has the RAMPS connected via USB.
The Android app connects to the laptop's IP on port 9999.

Usage:
  python serial_bridge.py COM3 250000

Then connect Android app to http://<laptop-ip>:9999
"""

import socket, threading, sys, serial, time, os, json, struct
from http.server import HTTPServer, BaseHTTPRequestHandler
from urllib.parse import urlparse, parse_qs

SERIAL_PORT = sys.argv[1] if len(sys.argv) > 1 else "COM3"
SERIAL_BAUD = int(sys.argv[2]) if len(sys.argv) > 2 else 250000
TCP_PORT = 9999

ser = None
gcode_lock = threading.Lock()

def serial_worker():
    global ser
    while True:
        try:
            ser = serial.Serial(SERIAL_PORT, SERIAL_BAUD, timeout=1)
            print(f"Connected to {SERIAL_PORT} @ {SERIAL_BAUD}")
            break
        except Exception as e:
            print(f"Waiting for serial: {e}")
            time.sleep(3)

def send_gcode(cmd):
    with gcode_lock:
        if not ser or not ser.is_open:
            return "Serial not connected"
        try:
            ser.write((cmd.strip() + "\n").encode())
            ser.flush()
            time.sleep(0.1)
            resp = ""
            while ser.in_waiting:
                resp += ser.read(ser.in_waiting).decode(errors='replace')
                time.sleep(0.05)
            return resp.strip() if resp.strip() else "OK"
        except Exception as e:
            return f"Error: {e}"

def send_feeder_move(n, r, a):
    """Send feeder command via Marlin protocol to RAMPS -> CNC Node"""
    cmd = f"M956 S{n} R{r} A{a}"
    return send_gcode(cmd)

class BridgeHandler(BaseHTTPRequestHandler):
    def log_message(self, format, *args):
        pass

    def do_GET(self):
        parsed = urlparse(self.path)
        params = parse_qs(parsed.query)

        if parsed.path == "/gcode" and "cmd" in params:
            resp = send_gcode(params["cmd"][0])

        elif parsed.path == "/feeder/move":
            n = int(params.get("n", [0])[0])
            r = int(params.get("r", [0])[0])
            a = int(params.get("a", [0])[0])
            resp = send_feeder_move(n, r, a)

        elif parsed.path == "/status":
            resp = send_gcode("M960")

        elif parsed.path == "/temp":
            resp = send_gcode("M105")

        elif parsed.path == "/pos":
            resp = send_gcode("M114")

        elif parsed.path == "/slice":
            resp = self.handle_slice(params)

        else:
            resp = json.dumps({
                "endpoints": {
                    "/gcode?cmd=...": "Send any G-code",
                    "/feeder/move?n=X&r=R&a=A": "Move feeder",
                    "/status": "ZiMMU status",
                    "/temp": "Temperatures",
                    "/pos": "Position",
                    "/slice": "Slice STL to G-code"
                }
            })

        self.send_response(200)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Content-Type", "text/plain")
        self.send_header("Content-Length", str(len(resp.encode())))
        self.end_headers()
        self.wfile.write(resp.encode())

    def handle_slice(self, params):
        """Basic STL -> G-code slicing placeholder.
        For real slicing, install PrusaSlicer CLI and set SLICER_PATH below.
        """
        SLICER_PATH = r"C:\Program Files\Prusa3D\PrusaSlicer\prusa-slicer-console.exe"
        if not os.path.exists(SLICER_PATH):
            return "SLICER_NOT_FOUND"

        stl_path = params.get("stl", [None])[0]
        if not stl_path or not os.path.exists(stl_path):
            return "STL_NOT_FOUND"

        out_path = stl_path.replace(".stl", ".gcode")
        import subprocess
        try:
            subprocess.run([SLICER_PATH, "--export-gcode", stl_path, "--output", out_path], 
                         capture_output=True, timeout=120)
            with open(out_path) as f:
                return f.read()
        except Exception as e:
            return f"SLICE_ERROR: {e}"

if __name__ == "__main__":
    threading.Thread(target=serial_worker, daemon=True).start()
    time.sleep(1)
    server = HTTPServer(("0.0.0.0", TCP_PORT), BridgeHandler)
    print(f"ZioUnified Bridge running on port {TCP_PORT}")
    print(f"Android app: connect to http://<laptop-ip>:{TCP_PORT}")
    server.serve_forever()
