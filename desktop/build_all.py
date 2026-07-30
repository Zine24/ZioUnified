#!/usr/bin/env python3
"""Build ZioUnified Desktop App into a portable .exe.

Usage:
    python build_all.py              # build single .exe (portable)
    python build_all.py --installer  # build .exe + create NSIS installer script
"""

import sys
import subprocess
import os

ROOT = os.path.dirname(os.path.abspath(__file__))

def build_exe():
    print("=" * 50)
    print("Building ZioUnified portable .exe (PyInstaller)...")
    print("=" * 50)
    launcher_dir = os.path.join(ROOT, "launcher")
    subprocess.check_call([sys.executable, "build.py", "--onefile"], cwd=launcher_dir)
    exe_path = os.path.join(launcher_dir, "dist", "ZioUnified.exe")
    if os.path.exists(exe_path):
        size = os.path.getsize(exe_path) / (1024 * 1024)
        print(f"\nDone: {exe_path} ({size:.1f} MB)")
    print()

if __name__ == "__main__":
    build_exe()
