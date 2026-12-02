"""
Native Windows Desktop Window (WebView2) + System Tray Companion
for 海克斯大乱斗助手 (Hextech ARAM Helper).

Combines:
- Option 1: Lightweight native standalone desktop window via Windows built-in WebView2 (no browser tabs/URL bar).
- Option 3: Minimize-to-tray background mode so closing the window keeps LCU + OCR overlay running silently
  in the Windows system tray, with full right-click tray controls and one-click restore/exit.
"""

import argparse
import ctypes
import json
import math
import os
import queue
import sys
import threading
import time
import urllib.request

from PIL import Image, ImageDraw
import pystray
import webview

# Enable Per-Monitor DPI awareness for crisp rendering on 1080p / 2K / 4K
try:
    ctypes.windll.shcore.SetProcessDpiAwareness(2)
except Exception:
    try:
        ctypes.windll.user32.SetProcessDPIAware()
    except Exception:
        pass

DWMWA_USE_IMMERSIVE_DARK_MODE = 20
SW_RESTORE = 9


def emit(obj):
    try:
        payload = (json.dumps(obj, ensure_ascii=False) + "\n").encode("utf-8")
        buf = getattr(sys.stdout, "buffer", None)
        if buf is not None:
            buf.write(payload)
            buf.flush()
        else:
            sys.stdout.write(payload.decode("utf-8", errors="replace"))
            sys.stdout.flush()
    except Exception:
        pass


def api_call(base_url, endpoint, method="GET", body=None, timeout=4):
    url = f"{base_url.rstrip('/')}{endpoint}"
    data = json.dumps(body).encode("utf-8") if body is not None else None
    headers = {"Accept": "application/json"}
    if data is not None:
        headers["Content-Type"] = "application/json"
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        raw = resp.read().decode("utf-8", errors="replace")
        return json.loads(raw) if raw else {}


def wait_for_backend(base_url, timeout_sec=15.0):
    deadline = time.time() + timeout_sec
    while time.time() < deadline:
        try:
            res = api_call(base_url, "/api/health", timeout=1.5)
            if res.get("ok"):
                return True
        except Exception:
            time.sleep(0.2)
    return False


def create_hextech_icon(size=64):
    """Draw a crisp Hextech Cyan & Gold hexagon icon in-memory using Pillow."""
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    cx, cy = size / 2, size / 2

    def hex_points(radius):
        pts = []
        for i in range(6):
            angle = math.radians(60 * i - 30)
            pts.append((cx + radius * math.cos(angle), cy + radius * math.sin(angle)))
        return pts

    # Outer gold-trimmed obsidian hexagon
    outer = hex_points(size * 0.45)
    draw.polygon(outer, fill=(10, 18, 34, 255), outline=(200, 170, 110, 255))
    # Draw thicker gold border
    for r_off in (-1, 0, 1):
        draw.polygon(hex_points(size * 0.44 + r_off * 0.6), outline=(200, 170, 110, 255))

    # Inner glowing Hextech cyan crystal hexagon
    inner = hex_points(size * 0.24)
    draw.polygon(inner, fill=(10, 200, 185, 255), outline=(240, 230, 210, 255))

    # Center highlight dot
    r_dot = max(2, size * 0.08)
    draw.ellipse((cx - r_dot, cy - r_dot, cx + r_dot, cy + r_dot), fill=(240, 250, 255, 255))
    return img


def apply_dark_titlebar_and_focus(title_text):
    """Apply Windows 10/11 immersive dark titlebar to our pywebview native window."""
    try:
        user32 = ctypes.windll.user32
        dwmapi = ctypes.windll.dwmapi
        hwnd = user32.FindWindowW(None, title_text)
        if hwnd:
            dark = ctypes.c_int(1)
            dwmapi.DwmSetWindowAttribute(
                hwnd,
                DWMWA_USE_IMMERSIVE_DARK_MODE,
                ctypes.byref(dark),
                ctypes.sizeof(dark),
            )
            return hwnd
    except Exception:
        pass
    return 0


class DesktopShell:
    def __init__(self, base_url, start_in_tray=False):
        self.base_url = base_url.rstrip("/")
        self.start_in_tray = start_in_tray
        self.title = "海克斯大乱斗助手 · ARAM: Mayhem"
        self.window = None
        self.tray = None
        self.is_quitting = False
        self.notified_tray_once = False
        self.ocr_running = False
        self.cmd_queue = queue.Queue()
        self.icon_image = create_hextech_icon(64)

    def _on_closing(self):
        """Intercept the window X button: hide to system tray instead of killing background LCU/OCR."""
        if self.is_quitting:
            return True
        if self.window is not None:
            self.window.hide()
        if self.tray and not self.notified_tray_once:
            self.notified_tray_once = True
            try:
                self.tray.notify(
                    "已最小化到右下角系统托盘，LCU 与局内 OCR 悬浮窗持续运行。右键托盘图标可恢复窗口或彻底退出。",
                    "海克斯大乱斗助手",
                )
            except Exception:
                pass
        return False

    def show_window(self):
        if self.window is None:
            return
        try:
            self.window.show()
            try:
                self.window.restore()
            except Exception:
                pass
            hwnd = apply_dark_titlebar_and_focus(self.title)
            if hwnd:
                user32 = ctypes.windll.user32
                user32.ShowWindow(hwnd, SW_RESTORE)
                user32.SetForegroundWindow(hwnd)
        except Exception:
            pass

    def hide_window(self):
        if self.window is not None:
            try:
                self.window.hide()
            except Exception:
                pass

    def _sync_ocr_state(self):
        try:
            st = api_call(self.base_url, "/api/ocr/status", timeout=2)
            self.ocr_running = bool(st.get("autoRunning"))
            if self.tray:
                self.tray.update_menu()
        except Exception:
            pass

    def _toggle_ocr(self, _icon=None, _item=None):
        def worker():
            try:
                self._sync_ocr_state()
                if self.ocr_running:
                    api_call(self.base_url, "/api/ocr/stop", method="POST", body={"closeOverlay": True})
                    self.ocr_running = False
                else:
                    api_call(self.base_url, "/api/ocr/start", method="POST", body={})
                    self.ocr_running = True
                if self.tray:
                    self.tray.update_menu()
            except Exception:
                pass

        threading.Thread(target=worker, daemon=True).start()

    def _scan_once(self, _icon=None, _item=None):
        def worker():
            try:
                api_call(self.base_url, "/api/ocr/scan-once", method="POST", body={})
            except Exception:
                pass

        threading.Thread(target=worker, daemon=True).start()

    def _preview_overlay(self, _icon=None, _item=None):
        def worker():
            try:
                api_call(self.base_url, "/api/ocr/test-overlay", method="POST", body={"durationMs": 10000})
            except Exception:
                pass

        threading.Thread(target=worker, daemon=True).start()

    def quit_app(self, _icon=None, _item=None):
        if self.is_quitting:
            return
        self.is_quitting = True
        emit({"event": "quit"})

        def shutdown_backend():
            try:
                api_call(self.base_url, "/api/app/quit", method="POST", body={}, timeout=1.5)
            except Exception:
                pass

        threading.Thread(target=shutdown_backend, daemon=True).start()

        if self.tray is not None:
            try:
                self.tray.stop()
            except Exception:
                pass
        if self.window is not None:
            try:
                self.window.destroy()
            except Exception:
                pass

    def _start_tray(self):
        menu = pystray.Menu(
            pystray.MenuItem("打开主窗口", lambda icon, item: self.show_window(), default=True),
            pystray.MenuItem("隐藏到托盘", lambda icon, item: self.hide_window()),
            pystray.Menu.SEPARATOR,
            pystray.MenuItem(
                lambda _item: "停止实时 OCR 悬浮窗" if self.ocr_running else "启动实时 OCR 悬浮窗",
                self._toggle_ocr,
                checked=lambda _item: self.ocr_running,
            ),
            pystray.MenuItem("立即 OCR 扫一次 (F8)", self._scan_once),
            pystray.MenuItem("桌面预览悬浮窗 (10秒)", self._preview_overlay),
            pystray.Menu.SEPARATOR,
            pystray.MenuItem("退出海克斯大乱斗助手", self.quit_app),
        )
        self.tray = pystray.Icon(
            "HextechARAMHelper",
            self.icon_image,
            "海克斯大乱斗助手（左键打开 / 右键菜单）",
            menu,
        )
        t = threading.Thread(target=self.tray.run, daemon=True)
        t.start()

    def _start_stdin_listener(self):
        """Listen for JSON commands from parent Node server (e.g. show / quit)."""
        def reader():
            stream = getattr(sys.stdin, "buffer", None)
            if stream is None:
                return
            for raw in stream:
                line = raw.decode("utf-8", errors="replace").strip()
                if not line:
                    continue
                try:
                    msg = json.loads(line)
                except Exception:
                    continue
                cmd = msg.get("cmd")
                if cmd == "show":
                    self.show_window()
                elif cmd == "hide":
                    self.hide_window()
                elif cmd == "sync_ocr":
                    self.ocr_running = bool(msg.get("autoRunning"))
                    if self.tray:
                        try:
                            self.tray.update_menu()
                        except Exception:
                            pass
                elif cmd == "quit":
                    self.quit_app()
                    return

        t = threading.Thread(target=reader, daemon=True)
        t.start()

    def _on_webview_started(self):
        # Poll OCR state occasionally so tray menu stays in sync with web buttons
        def background_init():
            time.sleep(0.4)
            apply_dark_titlebar_and_focus(self.title)
            self._sync_ocr_state()
            emit({"ready": True})
            while not self.is_quitting:
                time.sleep(3.0)
                self._sync_ocr_state()

        threading.Thread(target=background_init, daemon=True).start()

    def run(self):
        wait_for_backend(self.base_url, timeout_sec=15.0)
        self._start_tray()
        self._start_stdin_listener()

        self.window = webview.create_window(
            self.title,
            url=self.base_url,
            width=1280,
            height=820,
            min_size=(920, 620),
            background_color="#070B14",
            hidden=self.start_in_tray,
        )
        self.window.events.closing += self._on_closing

        # Prefer Windows built-in Edge WebView2 (edgechromium)
        webview.start(
            self._on_webview_started,
            gui="edgechromium",
            debug=False,
        )


def main():
    parser = argparse.ArgumentParser(description="Hextech ARAM Helper Native Desktop Shell")
    parser.add_argument("--url", default="http://127.0.0.1:3721", help="Local backend URL")
    parser.add_argument("--tray", action="store_true", help="Start minimized in system tray")
    args = parser.parse_args()

    shell = DesktopShell(args.url, start_in_tray=args.tray)
    shell.run()


if __name__ == "__main__":
    main()
