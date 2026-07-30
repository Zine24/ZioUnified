#!/usr/bin/env python3
"""ZioUnified Launcher – launch Visualizer, Flasher, Feeder Config, Serial Monitor."""

import sys
import os
import subprocess
import webbrowser
import tkinter as tk
from tkinter import ttk, messagebox

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
VISUALIZER_DIR = os.path.join(ROOT, "Desktop_Visualizer")
ELECTRON_DIR = os.path.join(ROOT, "electron")
DEFAULT_PORT = 8080


def find_browser():
    if sys.platform == "win32":
        return "start"
    elif sys.platform == "darwin":
        return "open"
    return "xdg-open"


def launch_visualizer():
    """Launch visualizer: try Electron first, fall back to browser."""
    electron_exe = os.path.join(ELECTRON_DIR, "node_modules", ".bin",
                                "electron" + (".cmd" if sys.platform == "win32" else ""))
    if os.path.exists(electron_exe):
        log(f"Launching Electron: {electron_exe}")
        subprocess.Popen([electron_exe, VISUALIZER_DIR], shell=(sys.platform == "win32"))
    else:
        launch_via_http()


def launch_via_http(port=DEFAULT_PORT):
    """Serve visualizer via HTTP and open browser."""
    log(f"Starting HTTP server on port {port}...")
    # Use Python's http.server to serve the visualizer
    server_proc = subprocess.Popen(
        [sys.executable, "-m", "http.server", str(port), "--directory", VISUALIZER_DIR],
        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
    )
    url = f"http://localhost:{port}/index.html"
    log(f"Opening {url} in browser...")
    webbrowser.open(url)
    return server_proc


def launch_firmware_flasher():
    """Open firmware directory in explorer/file manager."""
    fw_dir = os.path.join(ROOT, "..", "firmware", "Marlin")
    if not os.path.exists(fw_dir):
        # Try relative to script
        fw_dir = os.path.join(os.path.dirname(os.path.dirname(ROOT)), "firmware", "Marlin")
    if os.path.exists(fw_dir):
        log(f"Opening firmware directory: {fw_dir}")
        if sys.platform == "win32":
            os.startfile(fw_dir)
        elif sys.platform == "darwin":
            subprocess.Popen(["open", fw_dir])
        else:
            subprocess.Popen(["xdg-open", fw_dir])
    else:
        messagebox.showinfo("Firmware", "Firmware directory not found. Check your project structure.")


def launch_serial_monitor():
    """Launch a simple serial monitor using pyserial."""
    try:
        import serial.tools.list_ports
    except ImportError:
        messagebox.showerror("Missing Dependency",
                             "pyserial not installed.\nRun: pip install pyserial")
        return

    ports = [p.device for p in serial.tools.list_ports.comports()]

    mon = tk.Toplevel(app)
    mon.title("ZioUnified Serial Monitor")
    mon.geometry("600x400")
    mon.configure(bg="#050010")

    top = tk.Frame(mon, bg="#050010")
    top.pack(fill="x", padx=8, pady=4)

    tk.Label(top, text="Port:", fg="#f2f2ff", bg="#050010",
             font=("Segoe UI", 10)).pack(side="left")
    port_var = tk.StringVar()
    port_menu = ttk.Combobox(top, textvariable=port_var, values=ports, width=20)
    port_menu.pack(side="left", padx=4)
    if ports:
        port_var.set(ports[0])

    tk.Label(top, text="Baud:", fg="#f2f2ff", bg="#050010",
             font=("Segoe UI", 10)).pack(side="left", padx=(8, 0))
    baud_var = tk.StringVar(value="250000")
    baud_entry = tk.Entry(top, textvariable=baud_var, width=8,
                          bg="#120025", fg="#f2f2ff", relief="flat")
    baud_entry.pack(side="left", padx=4)

    output = tk.Text(mon, bg="#0a0018", fg="#00fff0",
                     font=("Consolas", 10), relief="flat", insertbackground="#f2f2ff")
    output.pack(fill="both", expand=True, padx=8, pady=4)

    ser = [None]

    def connect_monitor():
        if ser[0] and ser[0].is_open:
            ser[0].close()
            ser[0] = None
            btn_connect.config(text="Connect")
            return
        try:
            import serial
            s = serial.Serial(port_var.get(), int(baud_var.get()), timeout=0.1)
            ser[0] = s
            btn_connect.config(text="Disconnect")
            output.insert("end", f"[Connected to {s.port} @ {s.baudrate}]\n")
            output.see("end")
            poll_serial()
        except Exception as e:
            messagebox.showerror("Serial Error", str(e))

    def poll_serial():
        if not ser[0] or not ser[0].is_open:
            return
        try:
            while ser[0].in_waiting:
                line = ser[0].readline().decode(errors="replace")
                output.insert("end", line)
                output.see("end")
        except Exception:
            pass
        mon.after(50, poll_serial)

    btn_connect = tk.Button(top, text="Connect", command=connect_monitor,
                            bg="#120025", fg="#00fff0", relief="flat",
                            font=("Segoe UI", 9))
    btn_connect.pack(side="left", padx=8)


def log(msg):
    status_var.set(msg)
    app.update_idletasks()


def open_config():
    config_path = os.path.join(VISUALIZER_DIR, "index.html")
    if os.path.exists(config_path):
        webbrowser.open(config_path)


if __name__ == "__main__":
    app = tk.Tk()
    app.title("ZioUnified Launcher")
    app.geometry("520x380")
    app.configure(bg="#050010")

    try:
        app.iconbitmap(default=os.path.join(VISUALIZER_DIR, "icon.ico"))
    except Exception:
        pass

    title = tk.Label(app, text="ZioUnified", fg="#ff0099", bg="#050010",
                     font=("Segoe UI", 28, "bold"))
    title.pack(pady=(24, 0))

    subtitle = tk.Label(app, text="Desktop Control Suite", fg="#9aa0b6", bg="#050010",
                        font=("Segoe UI", 12))
    subtitle.pack(pady=(0, 20))

    btn_style = {
        "bg": "#120025", "fg": "#f2f2ff", "relief": "flat",
        "font": ("Segoe UI", 11), "width": 28, "height": 1,
        "cursor": "hand2",
    }
    btn_hover_bg = "#1e0040"

    buttons = [
        ("Launch Visualizer", launch_visualizer, "#ff0099"),
        ("Firmware Folder", launch_firmware_flasher, "#00fff0"),
        ("Serial Monitor", launch_serial_monitor, "#00ff66"),
        ("Open Config", open_config, "#ffcc00"),
    ]

    for text, cmd, accent in buttons:
        btn = tk.Button(app, text=text, command=cmd,
                        activebackground=btn_hover_bg,
                        activeforeground=accent,
                        **btn_style)
        btn.pack(pady=4)
        btn.bind("<Enter>", lambda e, b=btn, c=accent: (b.configure(fg=c)))
        btn.bind("<Leave>", lambda e, b=btn: (b.configure(fg="#f2f2ff")))

    status_var = tk.StringVar(value="Ready")
    status_bar = tk.Label(app, textvariable=status_var, fg="#9aa0b6", bg="#050010",
                          font=("Segoe UI", 9), anchor="w")
    status_bar.pack(side="bottom", fill="x", padx=12, pady=(0, 8))

    app.mainloop()
