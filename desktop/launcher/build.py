#!/usr/bin/env python3
"""Build ZioUnified Desktop App into a single .exe with PyInstaller.

Usage:
    python build.py              # single-folder build
    python build.py --onefile    # single .exe (recommended for distribution)
"""

import os
import sys
import shutil
import subprocess

LAUNCHER_DIR = os.path.dirname(os.path.abspath(__file__))
SCRIPT = os.path.join(LAUNCHER_DIR, "zio_app.py")
DIST_DIR = os.path.join(LAUNCHER_DIR, "dist")
ROOT = os.path.dirname(LAUNCHER_DIR)
VIZ_DIR = os.path.join(ROOT, "Desktop_Visualizer")

# Verify PyInstaller
try:
    import PyInstaller
except ImportError:
    print("Installing PyInstaller...")
    subprocess.check_call([sys.executable, "-m", "pip", "install", "pyinstaller", "-q"])
    import PyInstaller

onefile = "--onefile" in sys.argv or "-F" in sys.argv

# Clean previous builds
for d in ["build", "dist"]:
    path = os.path.join(LAUNCHER_DIR, d)
    if os.path.exists(path):
        shutil.rmtree(path, ignore_errors=True)
for f in os.listdir(LAUNCHER_DIR):
    if f.endswith(".spec"):
        os.remove(os.path.join(LAUNCHER_DIR, f))

cmd = [
    sys.executable, "-m", "PyInstaller",
    "--name", "ZioUnified",
    "--distpath", DIST_DIR,
    "--noconfirm",
    "--clean",
]

# Add the Desktop_Visualizer directory as data (bundled into the exe)
# This makes the visualizer self-contained
cmd.extend(["--add-data", f"{VIZ_DIR}{os.pathsep}Desktop_Visualizer"])

if onefile:
    cmd.append("--onefile")

# Windows: hide console by default (GUI app)
if sys.platform == "win32":
    cmd.append("--noconsole")

# Include required modules
cmd.extend(["--hidden-import", "http.server", "--hidden-import", "socketserver"])

cmd.append(SCRIPT)

print(f"Running PyInstaller...")
subprocess.check_call(cmd)

# Locate the output
exe_name = "ZioUnified.exe" if sys.platform == "win32" else "ZioUnified"
output_dir = os.path.join(DIST_DIR)
if onefile:
    output_path = os.path.join(output_dir, exe_name)
else:
    output_path = os.path.join(output_dir, "ZioUnified", exe_name)

if os.path.exists(output_path):
    size_mb = os.path.getsize(output_path) / (1024 * 1024)
    print(f"\nBuild complete!")
    print(f"  Output: {output_path}")
    print(f"  Size:   {size_mb:.1f} MB")
else:
    # Try alternate location
    alt = os.path.join(output_dir, exe_name)
    if os.path.exists(alt):
        size_mb = os.path.getsize(alt) / (1024 * 1024)
        print(f"\nBuild complete!")
        print(f"  Output: {alt}")
        print(f"  Size:   {size_mb:.1f} MB")
    else:
        print(f"\nBuild finished. Look in: {output_dir}")
