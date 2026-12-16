"""
Non-invasive, click-through, transparent always-on-top Windows overlay
for Hextech ARAM (ARAM: Mayhem) augment, shop and champion win rates.

Uses ONLY standard Windows window flags (WS_EX_LAYERED | WS_EX_TRANSPARENT |
WS_EX_TOPMOST | WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW) and Python stdlib tkinter.
Zero DLL injection, zero memory access, zero game hooking.
"""

import ctypes
from ctypes import wintypes
import json
import os
import queue
import sys
import threading
import tkinter as tk

# Enable Per-Monitor DPI awareness so screen coordinates match physical pixels 1:1
try:
    ctypes.windll.shcore.SetProcessDpiAwareness(2)
except Exception:
    try:
        ctypes.windll.user32.SetProcessDPIAware()
    except Exception:
        pass

GWL_EXSTYLE = -20
WS_EX_LAYERED = 0x00080000
WS_EX_TRANSPARENT = 0x00000020
WS_EX_TOPMOST = 0x00000008
WS_EX_NOACTIVATE = 0x08000000
WS_EX_TOOLWINDOW = 0x00000080

HWND_TOPMOST = -1
HWND_NOTOPMOST = -2
SWP_NOMOVE = 0x0002
SWP_NOSIZE = 0x0001
SWP_NOACTIVATE = 0x0010
SWP_SHOWWINDOW = 0x0040
SW_SHOWNOACTIVATE = 4

PROCESS_QUERY_LIMITED_INFORMATION = 0x1000
WDA_EXCLUDEFROMCAPTURE = 0x00000011


def supports_exclude_from_capture():
    try:
        ver = sys.getwindowsversion()
        return getattr(ver, "build", 0) >= 19041
    except Exception:
        return False

WM_HOTKEY = 0x0312
VK_F8 = 0x77
VK_F9 = 0x78
VK_F10 = 0x79

TRANSPARENT_COLOR = "#010203"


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


def is_game_foreground(overlay_hwnd=0):
    """Return True when the active foreground window belongs to the LoL game client (or our own overlay)."""
    try:
        user32 = ctypes.windll.user32
        hwnd = user32.GetForegroundWindow()
        if not hwnd:
            return False
        if overlay_hwnd and hwnd == overlay_hwnd:
            return True

        # 1. Check Win32 window class (works even when game runs elevated as Admin!)
        cls_buf = ctypes.create_unicode_buffer(256)
        if user32.GetClassNameW(hwnd, cls_buf, 256) > 0:
            if cls_buf.value == "RiotWindowClass":
                return True

        # 2. Check window title (fallback)
        title_buf = ctypes.create_unicode_buffer(256)
        if user32.GetWindowTextW(hwnd, title_buf, 256) > 0:
            if "League of Legends (TM) Client" in title_buf.value:
                return True

        # 3. Check executable image name via PROCESS_QUERY_LIMITED_INFORMATION (works on elevated processes)
        pid = wintypes.DWORD(0)
        user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
        if pid.value:
            kernel32 = ctypes.windll.kernel32
            hproc = kernel32.OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, False, pid.value)
            if hproc:
                try:
                    size = wintypes.DWORD(512)
                    exe_buf = ctypes.create_unicode_buffer(512)
                    if kernel32.QueryFullProcessImageNameW(hproc, 0, exe_buf, ctypes.byref(size)):
                        exe_name = os.path.basename(exe_buf.value).lower()
                        if exe_name == "league of legends.exe":
                            return True
                finally:
                    kernel32.CloseHandle(hproc)
    except Exception:
        pass
    return False


def _get_hwnd_exe_name(hwnd):
    try:
        user32 = ctypes.windll.user32
        pid = wintypes.DWORD(0)
        user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
        if pid.value:
            kernel32 = ctypes.windll.kernel32
            hproc = kernel32.OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, False, pid.value)
            if hproc:
                try:
                    size = wintypes.DWORD(512)
                    exe_buf = ctypes.create_unicode_buffer(512)
                    if kernel32.QueryFullProcessImageNameW(hproc, 0, exe_buf, ctypes.byref(size)):
                        return os.path.basename(exe_buf.value).lower()
                finally:
                    kernel32.CloseHandle(hproc)
    except Exception:
        pass
    return ""


def is_lol_client_hwnd(hwnd):
    if not hwnd:
        return False
    try:
        user32 = ctypes.windll.user32
        cls_buf = ctypes.create_unicode_buffer(256)
        if user32.GetClassNameW(hwnd, cls_buf, 256) > 0:
            if cls_buf.value == "RCLIENT":
                return True
            if cls_buf.value == "RiotWindowClass":
                return False
        exe_name = _get_hwnd_exe_name(hwnd)
        if exe_name == "leagueclientux.exe":
            return True
    except Exception:
        pass
    return False


def is_lol_client_foreground(overlay_hwnd=0):
    try:
        user32 = ctypes.windll.user32
        hwnd = user32.GetForegroundWindow()
        if not hwnd:
            return False
        if overlay_hwnd and hwnd == overlay_hwnd:
            return True
        return is_lol_client_hwnd(hwnd)
    except Exception:
        return False


def find_lol_client_rect():
    """Return (left, top, right, bottom) of visible LoL Lobby/ChampSelect client window, or None."""
    try:
        user32 = ctypes.windll.user32
        hwnd = user32.FindWindowW("RCLIENT", None)
        if hwnd and user32.IsWindowVisible(hwnd) and not user32.IsIconic(hwnd):
            rect = wintypes.RECT()
            if user32.GetWindowRect(hwnd, ctypes.byref(rect)):
                if (rect.right - rect.left) >= 600 and (rect.bottom - rect.top) >= 400:
                    return (rect.left, rect.top, rect.right, rect.bottom)
    except Exception:
        pass
    return None


def tier_colors(tier):
    t = str(tier or "").upper()
    if t == "OP":
        return ("#F5C518", "#070B14")
    if t == "T1":
        return ("#0AC8B9", "#070B14")
    if t == "T2":
        return ("#38BDF8", "#070B14")
    if t == "T3":
        return ("#475569", "#F1F5F9")
    return ("#991B1B", "#FECACA")


def fmt_pct(v, digits=2):
    if v is None:
        return "--"
    return f"{v * 100:.{digits}f}%"


def fmt_lift(v):
    if v is None:
        return "--"
    pct = v * 100
    return f"+{pct:.2f}%" if pct > 0 else f"{pct:.2f}%"


def winrate_color(wr, is_best):
    if is_best:
        return "#34D399"
    if wr >= 0.55:
        return "#C084FC"
    if wr >= 0.52:
        return "#0AC8B9"
    if wr >= 0.495:
        return "#F0E6D2"
    if wr >= 0.465:
        return "#FBBF24"
    return "#F87171"


def rarity_color(rarity):
    if rarity == "kPrismatic":
        return "#D8B4FE"
    if rarity == "kGold":
        return "#FACC15"
    return "#CBD5E1"


def start_hotkey_listener():
    """Register global Windows hotkeys F8/F9/F10 using standard RegisterHotKey API."""
    user32 = ctypes.windll.user32

    def loop():
        user32.RegisterHotKey(None, 1, 0, VK_F8)
        user32.RegisterHotKey(None, 2, 0, VK_F9)
        user32.RegisterHotKey(None, 3, 0, VK_F10)
        msg = wintypes.MSG()
        try:
            while user32.GetMessageW(ctypes.byref(msg), None, 0, 0) != 0:
                if msg.message == WM_HOTKEY:
                    if msg.wParam == 1:
                        emit({"event": "hotkey", "key": "F8"})
                    elif msg.wParam == 2:
                        emit({"event": "hotkey", "key": "F9"})
                    elif msg.wParam == 3:
                        emit({"event": "hotkey", "key": "F10"})
        finally:
            user32.UnregisterHotKey(None, 1)
            user32.UnregisterHotKey(None, 2)
            user32.UnregisterHotKey(None, 3)

    t = threading.Thread(target=loop, daemon=True)
    t.start()


def get_primary_screen_size(root):
    """Return physical primary monitor (width, height) consistent with .NET PrimaryScreen.Bounds."""
    try:
        user32 = ctypes.windll.user32
        sw = int(user32.GetSystemMetrics(0))
        sh = int(user32.GetSystemMetrics(1))
        if sw > 0 and sh > 0:
            return sw, sh
    except Exception:
        pass
    return root.winfo_screenwidth(), root.winfo_screenheight()


def _shop_layout(sw, sh, anchor, boots, px):
    """Place the build above the shop, and rates beside visible boots or in a side list."""
    ax = round(anchor.get("x", sw * 0.24))
    ay = round(anchor.get("y", sh * 0.17))
    # The shop can be moved and scaled independently of the screen resolution.
    unit = max(sh / 1440, min(sh / 810, (anchor.get("h") or sh / 60) / 18))
    gap = px(4)

    def rect(x, y, w, h):
        x = max(gap, min(round(x), sw - w - gap))
        y = max(gap, min(round(y), sh - h - gap))
        return x, y, x + w, y + h

    width, height = px(652), px(70)
    header = rect(ax + 486 * unit - width / 2, ay - 32 * unit - height, width, height)
    occupied = [header]
    for boot in boots:
        b = boot.get("box")
        if b:
            occupied.append((b["x"], b["y"], b["x"] + b["w"], b["y"] + b["h"]))

    def fits(area):
        x1, y1, x2, y2 = area
        return all(x2 <= l or x1 >= r or y2 <= t or y1 >= b for l, t, r, b in occupied)

    badges, listed = [], []
    for boot in boots:
        b = boot.get("box")
        if b:
            x, y, w, h = b["x"], b["y"], b["w"], b["h"]
            bw, bh = px(66 if boot.get("lowSample") else 60), px(24)
            # Prefer outward labels in the left quick-buy column. In dense grids,
            # never cover a neighbouring icon or assign a distant badge to a shoe.
            left = rect(x - bw - gap, y + (h - bh) / 2, bw, bh)
            right = rect(x + w + gap, y + (h - bh) / 2, bw, bh)
            below = rect(x + (w - bw) / 2, y + h + gap, bw, bh)
            above = rect(x + (w - bw) / 2, y - bh - gap, bw, bh)
            sides = (left, right) if x < ax else (right, left)
            spot = next(filter(fits, (*sides, below, above)), None)
            if spot:
                occupied.append(spot)
                badges.append((boot, spot))
                continue
        listed.append(boot)

    panel = None
    if listed:
        width, height = px(204), px(40) + px(27) * len(listed)
        # Leave the quick-buy flyout clear even when only some icons were found.
        x = ax - 210 * unit - width
        y = ay + 300 * unit - height / 2
        options = (rect(cx, cy, width, height)
                   for cx in (x, 0, sw - width)
                   for cy in (y, header[3] + gap, sh - height))
        panel = next(filter(fits, options), rect(0, y, width, height))
    return header, badges, panel, listed


class HextechOverlay:
    def __init__(self):
        self.cmd_queue = queue.Queue()
        self.active_payload = None
        self.last_render_key = None
        self.is_preview = False
        self.force_visible = False
        self.is_visible = False
        self.fg_tick = 0
        self.not_fg_streak = 0
        self.current_bounds = None

        self.root = tk.Tk()
        self.root.overrideredirect(True)
        self.root.attributes("-topmost", True)
        self.root.attributes("-transparentcolor", TRANSPARENT_COLOR)
        self.root.configure(bg=TRANSPARENT_COLOR)

        self.screen_w, self.screen_h = get_primary_screen_size(self.root)
        self.win_w, self.win_h = 320, 120
        self.root.geometry(f"{self.win_w}x{self.win_h}+0+0")

        self.canvas = tk.Canvas(
            self.root,
            width=self.win_w,
            height=self.win_h,
            bg=TRANSPARENT_COLOR,
            highlightthickness=0,
            bd=0,
        )
        self.canvas.pack(fill="both", expand=True)

        self.root.update_idletasks()
        self._apply_click_through()
        self.root.withdraw()

        # Independent ChampSelect Tier Overlay window (click-through, follows LoL client)
        self.cs_payload = None
        self.cs_render_key = None
        self.cs_is_preview = False
        self.cs_force_visible = False
        self.cs_is_visible = False
        self.cs_not_fg_streak = 0
        self.cs_win_w, self.cs_win_h = 320, 420

        self.cs_win = tk.Toplevel(self.root)
        self.cs_win.overrideredirect(True)
        self.cs_win.attributes("-topmost", True)
        self.cs_win.attributes("-transparentcolor", TRANSPARENT_COLOR)
        self.cs_win.configure(bg=TRANSPARENT_COLOR)
        self.cs_win.geometry(f"{self.cs_win_w}x{self.cs_win_h}+0+0")
        self.cs_canvas = tk.Canvas(
            self.cs_win,
            width=self.cs_win_w,
            height=self.cs_win_h,
            bg=TRANSPARENT_COLOR,
            highlightthickness=0,
            bd=0,
        )
        self.cs_canvas.pack(fill="both", expand=True)
        self.cs_win.update_idletasks()
        self._apply_click_through_to(self._get_cs_hwnd(), exclude_capture=False)
        self.cs_win.withdraw()

        self._start_stdin_reader()
        start_hotkey_listener()
        emit({"ready": True, "screenW": self.screen_w, "screenH": self.screen_h})

    def _get_hwnd(self):
        try:
            user32 = ctypes.windll.user32
            return user32.GetParent(self.root.winfo_id()) or self.root.winfo_id()
        except Exception:
            return 0

    def _get_cs_hwnd(self):
        try:
            user32 = ctypes.windll.user32
            return user32.GetParent(self.cs_win.winfo_id()) or self.cs_win.winfo_id()
        except Exception:
            return 0

    def _apply_click_through_to(self, hwnd, exclude_capture=True, reassert_topmost=False):
        try:
            if not hwnd:
                return
            user32 = ctypes.windll.user32
            ex_style = user32.GetWindowLongW(hwnd, GWL_EXSTYLE)
            new_style = (
                ex_style
                | WS_EX_LAYERED
                | WS_EX_TRANSPARENT
                | WS_EX_TOPMOST
                | WS_EX_NOACTIVATE
                | WS_EX_TOOLWINDOW
            )
            user32.SetWindowLongW(hwnd, GWL_EXSTYLE, new_style)
            if reassert_topmost:
                user32.SetWindowPos(
                    hwnd,
                    HWND_NOTOPMOST,
                    0,
                    0,
                    0,
                    0,
                    SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
                )
            user32.SetWindowPos(
                hwnd,
                HWND_TOPMOST,
                0,
                0,
                0,
                0,
                SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
            )
            # Exclude the game overlay from desktop capture on Win10 2004+ / Win11
            if exclude_capture and supports_exclude_from_capture():
                user32.SetWindowDisplayAffinity(hwnd, WDA_EXCLUDEFROMCAPTURE)
        except Exception as e:
            emit({"warn": f"click-through setup failed: {e}"})

    def _apply_click_through(self, reassert_topmost=False):
        self._apply_click_through_to(
            self._get_hwnd(),
            exclude_capture=True,
            reassert_topmost=reassert_topmost,
        )

    def _start_stdin_reader(self):
        def reader():
            stream = getattr(sys.stdin, "buffer", None)
            if stream is not None:
                for raw_bytes in stream:
                    line = raw_bytes.decode("utf-8", errors="replace").strip()
                    if not line:
                        continue
                    try:
                        msg = json.loads(line)
                        self.cmd_queue.put(msg)
                        if msg.get("cmd") == "quit":
                            return
                    except Exception:
                        pass
            else:
                for raw in sys.stdin:
                    line = raw.strip()
                    if not line:
                        continue
                    try:
                        msg = json.loads(line)
                        self.cmd_queue.put(msg)
                        if msg.get("cmd") == "quit":
                            return
                    except Exception:
                        pass
            self.cmd_queue.put({"cmd": "quit"})

        t = threading.Thread(target=reader, daemon=True)
        t.start()

    def _draw_rounded_rect_on(self, canvas, x1, y1, x2, y2, r=12, **kwargs):
        points = [
            x1 + r, y1,
            x2 - r, y1,
            x2, y1,
            x2, y1 + r,
            x2, y2 - r,
            x2, y2,
            x2 - r, y2,
            x1 + r, y2,
            x1, y2,
            x1, y2 - r,
            x1, y1 + r,
            x1, y1,
        ]
        return canvas.create_polygon(points, smooth=True, **kwargs)

    def _draw_rounded_rect(self, x1, y1, x2, y2, r=12, **kwargs):
        return self._draw_rounded_rect_on(self.canvas, x1, y1, x2, y2, r=r, **kwargs)

    def _hide_window(self, clear_payload=False):
        if clear_payload:
            self.active_payload = None
            self.last_render_key = None
            self.is_preview = False
            self.force_visible = False
            self.current_bounds = None
            self.canvas.delete("all")
        if self.is_visible:
            self.root.withdraw()
            self.is_visible = False
            emit({"event": "bounds", "visible": False})

    def _show_window(self, reassert_topmost=False):
        # Ensure WS_EX_NOACTIVATE is set BEFORE mapping so showing never steals focus from LoL
        self._apply_click_through(reassert_topmost=reassert_topmost)
        if not self.is_visible:
            self.root.deiconify()
        self.root.update_idletasks()
        try:
            user32 = ctypes.windll.user32
            hwnd = self._get_hwnd()
            if hwnd:
                user32.ShowWindow(hwnd, SW_SHOWNOACTIVATE)
                if reassert_topmost:
                    user32.SetWindowPos(
                        hwnd,
                        HWND_NOTOPMOST,
                        0,
                        0,
                        0,
                        0,
                        SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
                    )
                user32.SetWindowPos(
                    hwnd,
                    HWND_TOPMOST,
                    0,
                    0,
                    0,
                    0,
                    SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_SHOWWINDOW,
                )
        except Exception:
            pass
        self._apply_click_through(reassert_topmost=False)
        self.is_visible = True
        self.not_fg_streak = 0
        if self.active_payload:
            emit({"event": "bounds", "visible": True, "bounds": self.current_bounds})

    def _render_cards(self, payload):
        cards = payload.get("cards") or []
        if not cards:
            self._hide_window(clear_payload=True)
            return

        # Compute stable render key so identical cards at near-identical positions never flicker or jump
        is_preview = bool(payload.get("isPreview"))
        force_visible = bool(payload.get("forceVisible")) or is_preview
        force_redraw = bool(payload.get("forceRedraw"))
        champ_name = payload.get("championName") or ""
        card_ids_key = tuple(c.get("id") for c in cards)

        # Sync physical screen size (supports 1080p, 2K 1440p, 4K 2160p, 16:10, and 21:9 ultrawide)
        sw, sh = get_primary_screen_size(self.root)
        payload_sw = payload.get("screenW")
        payload_sh = payload.get("screenH")
        if payload_sw and payload_sh and int(payload_sw) > 0 and int(payload_sh) > 0:
            sw, sh = int(payload_sw), int(payload_sh)
        if sw != self.screen_w or sh != self.screen_h:
            self.screen_w, self.screen_h = sw, sh
            self.last_render_key = None

        # Aspect-safe resolution scaling: 1080p=1.00, 2K(1440p)=1.33, 4K(2160p)=1.80
        scale = max(0.85, min(1.80, min(sw / 1920.0, sh / 1080.0)))
        def px(val):
            return int(round(val * scale))

        # Slightly tighter badge width for 4-card Jhin encounter so all 4 badges fit crisply side-by-side
        is_four_cards = len(cards) >= 4
        badge_w = px(250) if is_four_cards else px(276)
        badge_h = px(132)
        gap_x = px(12) if is_four_cards else px(16)
        margin = px(16)

        # Compute uniform row anchor Y so all 3 badges align on a crisp, steady horizontal line
        raw_anchors = []
        for idx, card in enumerate(cards):
            box = card.get("box")
            rel = card.get("relativeAnchor")
            if box:
                anchor_cx = box["x"] + box["w"] / 2
                anchor_y = box["y"]
            elif rel:
                anchor_cx = (rel["xr"] + rel["wr"] / 2) * sw
                anchor_y = rel["yr"] * sh
            else:
                anchor_cx = sw * (0.28 + idx * 0.22)
                anchor_y = sh * 0.34
            raw_anchors.append((anchor_cx, anchor_y, card))

        uniform_anchor_y = min(a[1] for a in raw_anchors)
        row_y1 = int(uniform_anchor_y - badge_h - px(28))
        if row_y1 < px(20):
            # Only flip below title if there truly isn't enough room above even without banner
            if uniform_anchor_y < badge_h + px(28):
                row_y1 = int(uniform_anchor_y + px(48))
            else:
                row_y1 = px(20)
        row_y1 = max(margin, min(sh - badge_h - margin, row_y1))

        placements = []
        for anchor_cx, _anchor_y, card in raw_anchors:
            x1 = int(anchor_cx - badge_w / 2)
            x1 = max(margin, min(sw - badge_w - margin, x1))
            placements.append([x1, row_y1, card])

        # Prevent horizontal overlap between adjacent badges
        placements.sort(key=lambda item: item[0])
        for i in range(1, len(placements)):
            prev_x = placements[i - 1][0]
            if placements[i][0] < prev_x + badge_w + gap_x:
                placements[i][0] = min(sw - badge_w - margin, prev_x + badge_w + gap_x)

        # Top banner geometry
        banner_text = (
            f"海克斯大乱斗助手 · 悬浮窗预览（{champ_name} · 10秒后自动隐藏，按 F10 立即关闭）"
            if is_preview
            else f"海克斯大乱斗助手 · {champ_name} 实时胜率识别（F8 手动扫 / F10 隐藏）"
        )
        banner_half_w = px(320) if is_preview else px(290)
        banner_h = px(34)
        bx1 = max(margin, int(sw / 2 - banner_half_w))
        bx2 = min(sw - margin, int(sw / 2 + banner_half_w))
        by1 = max(px(12), min(p[1] for p in placements) - px(48))
        show_banner = by1 >= px(10)

        # Compute tight bounding window rect so we ONLY occupy the strip above cards (never cover card titles!)
        pad_x = px(14)
        pad_top = px(10)
        pad_bottom = px(3)
        min_x = min(p[0] for p in placements)
        max_x = max(p[0] + badge_w for p in placements)
        min_y = min(p[1] - px(16) for p in placements)
        max_y = max(p[1] + badge_h + px(11) for p in placements)
        if show_banner:
            min_x = min(min_x, bx1)
            max_x = max(max_x, bx2)
            min_y = min(min_y, by1)
            max_y = max(max_y, by1 + banner_h)

        win_x1 = max(0, int(min_x - pad_x))
        win_y1 = max(0, int(min_y - pad_top))
        win_x2 = min(sw, int(max_x + pad_x))
        win_y2 = min(sh, int(max_y + pad_bottom))
        win_w = max(100, win_x2 - win_x1)
        win_h = max(80, win_y2 - win_y1)

        # Quantize positions proportional to resolution so tiny OCR pixel jitter won't trigger redraw
        grid = max(10, px(12))
        render_key = (
            is_preview,
            champ_name,
            card_ids_key,
            sw,
            sh,
            tuple((p[0] // grid, p[1] // grid) for p in placements),
        )
        if (not force_redraw) and self.last_render_key == render_key and self.active_payload is not None:
            self.force_visible = force_visible
            self.is_preview = is_preview
            if force_visible or is_game_foreground(self._get_hwnd()):
                if not self.is_visible:
                    self._show_window(reassert_topmost=True)
                else:
                    # Keep topmost Z-order refreshed without redrawing
                    self._apply_click_through(reassert_topmost=False)
            return

        self.last_render_key = render_key
        self.active_payload = payload
        self.is_preview = is_preview
        self.force_visible = force_visible
        self.current_bounds = {"x1": win_x1, "y1": win_y1, "x2": win_x2, "y2": win_y2}

        self.win_w, self.win_h = win_w, win_h
        self.root.geometry(f"{win_w}x{win_h}+{win_x1}+{win_y1}")
        self.canvas.configure(width=win_w, height=win_h)
        self.canvas.delete("all")

        # Negative Tk font sizes specify exact pixels (immune to Windows DPI double-scaling across 1080p/2K/4K)
        font_banner = ("Microsoft YaHei UI", -px(14), "bold")
        font_best_tag = ("Microsoft YaHei UI", -px(13), "bold")
        font_rank = ("Microsoft YaHei UI", -px(12), "bold")
        font_rarity = ("Microsoft YaHei UI", -px(12), "bold")
        font_name = ("Microsoft YaHei UI", -px(15), "bold")
        font_wr = ("Segoe UI", -px(30), "bold")
        font_lift = ("Microsoft YaHei UI", -px(13), "bold")
        font_sub = ("Microsoft YaHei UI", -px(12))

        border_w = max(2, px(2))

        # Top banner (shifted into local tight-window coordinates)
        if show_banner:
            lbx1 = bx1 - win_x1
            lbx2 = bx2 - win_x1
            lby1 = by1 - win_y1
            self._draw_rounded_rect(
                lbx1, lby1, lbx2, lby1 + banner_h, r=px(10), fill="#09101E", outline="#C8AA6E", width=1
            )
            self.canvas.create_text(
                (lbx1 + lbx2) // 2,
                lby1 + banner_h // 2,
                text=banner_text,
                fill="#F0E6D2",
                font=font_banner,
            )

        for abs_x1, abs_y1, card in placements:
            x1 = abs_x1 - win_x1
            y1 = abs_y1 - win_y1
            x2 = x1 + badge_w
            y2 = y1 + badge_h
            is_best = bool(card.get("isBest"))
            wr = card.get("winRate") or 0
            lift = card.get("lift") or 0
            pick = card.get("pickRate") or 0
            diff = card.get("diffFromBest") or 0
            verdict = card.get("verdict") or ""
            is_trap = ("陷阱" in verdict) or (lift <= -0.03)
            rarity = card.get("rarity") or "kGold"
            rarity_lbl = card.get("rarityLabel") or ""
            name = card.get("name") or ""

            if is_best:
                self._draw_rounded_rect(
                    x1 - px(4), y1 - px(4), x2 + px(4), y2 + px(4),
                    r=px(15), fill="", outline="#0AC8B9", width=max(2, px(3))
                )
                self._draw_rounded_rect(
                    x1, y1, x2, y2, r=px(12), fill="#0A1E29", outline="#F5C518", width=border_w
                )
                self._draw_rounded_rect(
                    x1 + px(12), y1 - px(14), x2 - px(12), y1 + px(14),
                    r=px(9), fill="#0AC8B9", outline="#F5C518", width=1
                )
                self.canvas.create_text(
                    (x1 + x2) // 2,
                    y1,
                    text="★ 胜率最高 · 推荐选这个",
                    fill="#070B14",
                    font=font_best_tag,
                )
            elif is_trap:
                self._draw_rounded_rect(
                    x1, y1, x2, y2, r=px(12), fill="#1E0C12", outline="#F87171", width=border_w
                )
                self.canvas.create_text(
                    x1 + px(14),
                    y1 + px(17),
                    anchor="w",
                    text=f"⚠ #{card.get('compareRank', 3)} 慎选/低胜率",
                    fill="#FCA5A5",
                    font=font_rank,
                )
            else:
                self._draw_rounded_rect(
                    x1, y1, x2, y2, r=px(12), fill="#0B1220", outline="#64748B", width=border_w
                )
                self.canvas.create_text(
                    x1 + px(14),
                    y1 + px(17),
                    anchor="w",
                    text=f"#{card.get('compareRank', 2)} {verdict or '备选'}",
                    fill="#CBD5E1",
                    font=font_rank,
                )

            # Rarity pill on top-right
            self.canvas.create_text(
                x2 - px(14),
                y1 + (px(28) if is_best else px(17)),
                anchor="e",
                text=rarity_lbl,
                fill=rarity_color(rarity),
                font=font_rarity,
            )

            # Augment name
            short_name = name if len(name) <= 10 else name[:10] + "…"
            self.canvas.create_text(
                x1 + px(14),
                y1 + (px(44) if is_best else px(40)),
                anchor="w",
                text=short_name,
                fill="#F0E6D2",
                font=font_name,
            )

            # Big Win Rate Number
            self.canvas.create_text(
                x1 + px(14),
                y1 + px(82),
                anchor="w",
                text=fmt_pct(wr),
                fill=winrate_color(wr, is_best),
                font=font_wr,
            )

            # Lift + diff on the right side
            lift_color = "#34D399" if lift >= 0.01 else ("#F87171" if lift <= -0.02 else "#CBD5E1")
            self.canvas.create_text(
                x2 - px(14),
                y1 + px(72),
                anchor="e",
                text=f"增幅 {fmt_lift(lift)}",
                fill=lift_color,
                font=font_lift,
            )

            sub_right = f"登场 {fmt_pct(pick, 1)}" if is_best else f"差值 {fmt_lift(diff)}"
            self.canvas.create_text(
                x2 - px(14),
                y1 + px(94),
                anchor="e",
                text=sub_right,
                fill="#94A3B8",
                font=font_sub,
            )

            # Bottom progress bar
            bar_x1 = x1 + px(14)
            bar_x2 = x2 - px(14)
            bar_y = y2 - px(15)
            bar_h = max(4, px(5))
            self.canvas.create_rectangle(bar_x1, bar_y, bar_x2, bar_y + bar_h, fill="#1E293B", outline="")
            ratio = max(0.08, min(1.0, (wr - 0.35) * 3.1))
            fill_x2 = int(bar_x1 + (bar_x2 - bar_x1) * ratio)
            bar_fill = "#0AC8B9" if is_best else ("#EF4444" if is_trap else "#C8AA6E")
            self.canvas.create_rectangle(bar_x1, bar_y, fill_x2, bar_y + bar_h, fill=bar_fill, outline="")

            # Small pointer triangle pointing down to the game card below
            mid_x = (x1 + x2) // 2
            self.canvas.create_polygon(
                mid_x - px(8), y2,
                mid_x + px(8), y2,
                mid_x, y2 + px(10),
                fill="#0AC8B9" if is_best else ("#F87171" if is_trap else "#64748B"),
                outline="",
            )

        # Display immediately for preview/manual scans, or when LoL game window is foreground
        if self.force_visible or is_game_foreground(self._get_hwnd()):
            self._show_window(reassert_topmost=force_redraw)
        else:
            self._hide_window(clear_payload=False)

    def _render_shop(self, payload):
        build = payload.get("build") or {}
        boots = payload.get("boots") or []
        if not build and not boots:
            self._hide_window(clear_payload=True)
            return

        sw, sh = get_primary_screen_size(self.root)
        sw, sh = int(payload.get("screenW") or sw), int(payload.get("screenH") or sh)
        self.screen_w, self.screen_h = sw, sh
        scale = max(0.8, min(2, sw / 1920, sh / 1080))

        def px(value):
            return round(value * scale)

        header, badges, panel, listed = _shop_layout(sw, sh, payload.get("shopAnchor") or {}, boots, px)
        self.is_preview = bool(payload.get("isPreview"))
        self.force_visible = self.is_preview or bool(payload.get("forceVisible"))
        self.active_payload = payload
        # The centre of this window is transparent. Do not exclude the entire
        # shop from the next OCR scan, even when replacing an augment overlay.
        self.current_bounds = None
        champ = payload.get("championName") or ""
        redraw = bool(payload.get("forceRedraw"))
        key = ("shop", sw, sh, self.is_preview, champ, build, header, badges, panel, listed)
        if key == self.last_render_key and not redraw:
            if not self.is_visible and (self.force_visible or is_game_foreground(self._get_hwnd())):
                self._show_window(reassert_topmost=True)
            return
        self.last_render_key = key

        areas = [header, *(box for _, box in badges)]
        if panel:
            areas.append(panel)
        ox = min(a[0] for a in areas) - px(2)
        oy = min(a[1] for a in areas) - px(2)
        self.win_w = max(a[2] for a in areas) - ox + px(2)
        self.win_h = max(a[3] for a in areas) - oy + px(2)
        self.root.geometry(f"{self.win_w}x{self.win_h}+{ox}+{oy}")
        c = self.canvas
        c.configure(width=self.win_w, height=self.win_h)
        c.delete("all")

        def background(area, border="#C8AA6E", radius=10):
            x1, y1, x2, y2 = area
            self._draw_rounded_rect(x1 - ox, y1 - oy, x2 - ox, y2 - oy, r=px(radius),
                                    fill="#080F1D", outline=border, width=px(1))

        def label(x, y, text, color, size, anchor="w"):
            c.create_text(x - ox, y - oy, text=text, fill=color, anchor=anchor,
                          font=("Microsoft YaHei UI", -px(size), "bold"))

        background(header)
        x1, y1, x2, _ = header
        title = " · ".join(filter(None, ("预览" if self.is_preview else "", champ, "推荐三件套")))
        label(x1 + px(16), y1 + px(18), title, "#C8AA6E", 14)
        has_low_sample = any(b.get("lowSample") and b.get("winRate") is not None for b in boots)
        if has_low_sample and not panel:
            label((x1 + x2) // 2, y1 + px(18), "* 样本较少", "#94A3B8", 11, "center")
        if build:
            summary = f"组合胜率 {fmt_pct(build.get('winRate'), 1)}"
            if build.get("games"):
                summary += f"   ·   {build['games']:,} 场"
            label(x2 - px(16), y1 + px(18), summary, "#5EEAD4", 14, "e")
            for i, name in enumerate(build["items"]):
                x, y = x1 + px(17 + 212 * i), y1 + px(47)
                label(x, y, str(i + 1), "#0AC8B9", 16)
                label(x + px(21), y, name, "#F0E6D2", min(17, 164 / max(1, len(name))))
                if i < 2:
                    label(x + px(190), y, "›", "#C8AA6E", 20, "center")
        else:
            label(x1 + px(16), y1 + px(47), "暂无三件套数据", "#94A3B8", 15)

        best = max((b["winRate"] for b in boots if b.get("winRate") is not None
                    and not b.get("lowSample")), default=None)

        def rate(boot):
            wr = boot.get("winRate")
            if wr is None:
                return "—", "#94A3B8"
            if boot.get("lowSample"):
                return fmt_pct(wr, 1) + "*", "#94A3B8"
            return fmt_pct(wr, 1), "#34D399" if wr == best else "#F0E6D2"

        for boot, box in badges:
            text, color = rate(boot)
            background(box, "#0AC8B9" if color == "#34D399" else "#475569", 6)
            l, t, r, b = box
            label((l + r) // 2, (t + b) // 2, text, color, 13, "center")
        if panel:
            background(panel, "#475569")
            l, t, r, _ = panel
            label(l + px(12), t + px(17), "鞋子胜率", "#C8AA6E", 14)
            if has_low_sample:
                label(r - px(12), t + px(17), "* 样本较少", "#94A3B8", 11, "e")
            for i, boot in enumerate(listed):
                y = t + px(45) + i * px(27)
                text, color = rate(boot)
                label(l + px(12), y, boot["name"], "#CBD5E1", 13)
                label(r - px(12), y, text, color, 14, "e")

        if self.force_visible or is_game_foreground(self._get_hwnd()):
            self._show_window(reassert_topmost=redraw)
        else:
            self._hide_window(clear_payload=False)

    # --- ChampSelect Champion Tier Floating Overlay ---
    def _hide_champ_select(self, clear_payload=False):
        if clear_payload:
            self.cs_payload = None
            self.cs_render_key = None
            self.cs_is_preview = False
            self.cs_force_visible = False
            self.cs_canvas.delete("all")
        if self.cs_is_visible:
            self.cs_win.withdraw()
            self.cs_is_visible = False

    def _show_champ_select(self, reassert_topmost=False):
        hwnd = self._get_cs_hwnd()
        self._apply_click_through_to(hwnd, exclude_capture=False, reassert_topmost=reassert_topmost)
        if not self.cs_is_visible:
            self.cs_win.deiconify()
        self.cs_win.update_idletasks()
        try:
            user32 = ctypes.windll.user32
            hwnd = self._get_cs_hwnd()
            if hwnd:
                user32.ShowWindow(hwnd, SW_SHOWNOACTIVATE)
                if reassert_topmost:
                    user32.SetWindowPos(
                        hwnd, HWND_NOTOPMOST, 0, 0, 0, 0,
                        SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
                    )
                user32.SetWindowPos(
                    hwnd, HWND_TOPMOST, 0, 0, 0, 0,
                    SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_SHOWWINDOW,
                )
        except Exception:
            pass
        self._apply_click_through_to(self._get_cs_hwnd(), exclude_capture=False, reassert_topmost=False)
        self.cs_is_visible = True
        self.cs_not_fg_streak = 0

    def _render_champ_select(self, payload):
        my_champ = payload.get("myChampion")
        personal = payload.get("personalChampions") or []
        bench = payload.get("benchChampions") or []
        team = payload.get("teamChampions") or []
        if not my_champ and not personal and not bench and not team:
            self._hide_champ_select(clear_payload=True)
            return

        is_preview = bool(payload.get("isPreview"))
        force_visible = bool(payload.get("forceVisible")) or is_preview
        band_label = payload.get("bandLabel") or "全体"
        patch = payload.get("patch") or "16.23"

        sw, sh = get_primary_screen_size(self.root)
        scale = max(0.85, min(1.55, min(sw / 1920.0, sh / 1080.0)))
        def px(val):
            return int(round(val * scale))

        panel_w = px(316)
        pad = px(12)
        header_h = px(38)
        my_card_h = px(92) if my_champ else 0
        row_h = px(28)
        sec_title_h = px(24)
        footer_h = px(24)

        bench_show = bench[:8]
        team_show = team[:5]

        total_h = pad + header_h + px(8)
        if my_champ:
            total_h += my_card_h + px(10)
        if personal:
            total_h += sec_title_h + len(personal) * row_h + px(8)
        if bench_show:
            total_h += sec_title_h + len(bench_show) * row_h + px(10)
        if team_show:
            total_h += sec_title_h + len(team_show) * row_h + px(8)
        total_h += footer_h + pad
        total_h = min(sh - px(32), max(px(140), total_h))

        # Anchor neatly beside the right edge of the LoL client window (or top-right of screen if not found)
        client_rect = None if is_preview else find_lol_client_rect()
        if client_rect:
            cl_l, cl_t, cl_r, cl_b = client_rect
            if cl_r + px(12) + panel_w <= sw - px(8):
                win_x = cl_r + px(12)
            else:
                win_x = max(px(12), cl_r - panel_w - px(14))
            win_y = max(px(16), min(sh - total_h - px(16), cl_t + px(44)))
        else:
            win_x = max(px(16), sw - panel_w - px(24))
            win_y = px(76)

        render_key = (
            is_preview,
            band_label,
            patch,
            my_champ.get("id") if my_champ else None,
            tuple(item.get("id") for item in personal),
            tuple(b.get("id") for b in bench_show),
            tuple(t.get("id") for t in team_show),
            win_x // 16,
            win_y // 16,
        )
        if self.cs_render_key == render_key and self.cs_payload is not None:
            self.cs_force_visible = force_visible
            self.cs_is_preview = is_preview
            if force_visible or is_lol_client_foreground(self._get_cs_hwnd()):
                if not self.cs_is_visible:
                    self._show_champ_select(reassert_topmost=True)
            return

        self.cs_render_key = render_key
        self.cs_payload = payload
        self.cs_is_preview = is_preview
        self.cs_force_visible = force_visible
        self.cs_win_w, self.cs_win_h = panel_w, total_h
        self.cs_win.geometry(f"{panel_w}x{total_h}+{win_x}+{win_y}")
        self.cs_canvas.configure(width=panel_w, height=total_h)
        self.cs_canvas.delete("all")

        c = self.cs_canvas
        # Outer panel card
        self._draw_rounded_rect_on(
            c, 2, 2, panel_w - 2, total_h - 2, r=px(14),
            fill="#080F1D", outline="#C8AA6E", width=max(2, px(2))
        )

        f_hdr = ("Microsoft YaHei UI", -px(13), "bold")
        f_sub = ("Microsoft YaHei UI", -px(11))
        f_sec = ("Microsoft YaHei UI", -px(11), "bold")
        f_tier = ("Segoe UI", -px(11), "bold")
        f_tier_lg = ("Segoe UI", -px(13), "bold")
        f_name = ("Microsoft YaHei UI", -px(12), "bold")
        f_name_lg = ("Microsoft YaHei UI", -px(16), "bold")
        f_wr = ("Segoe UI", -px(13), "bold")
        f_wr_lg = ("Segoe UI", -px(24), "bold")
        f_tag = ("Microsoft YaHei UI", -px(10), "bold")

        y = pad
        # Header bar
        self._draw_rounded_rect_on(
            c, pad, y, panel_w - pad, y + header_h, r=px(9),
            fill="#0F1C30", outline="#1E3A5F", width=1
        )
        hdr_title = (
            f"选人 T 度预览 · 国服{band_label}"
            if is_preview
            else f"海克斯选人 T 度 · 国服{band_label}"
        )
        c.create_text(pad + px(10), y + header_h // 2, anchor="w", text=hdr_title, fill="#F0E6D2", font=f_hdr)
        c.create_text(panel_w - pad - px(10), y + header_h // 2, anchor="e", text=f"v{patch}", fill="#C8AA6E", font=f_sub)
        y += header_h + px(8)

        # Section 1: My current champion card
        if my_champ:
            my_tier = my_champ.get("tier") or "T2"
            t_bg, t_fg = tier_colors(my_tier)
            my_wr = my_champ.get("winRate") or 0
            my_rank = my_champ.get("rank") or 0
            my_name = my_champ.get("name") or ""
            top_augs = my_champ.get("topAugs") or []

            self._draw_rounded_rect_on(
                c, pad, y, panel_w - pad, y + my_card_h, r=px(10),
                fill="#0D2230", outline="#0AC8B9", width=max(1, px(2))
            )
            c.create_text(pad + px(10), y + px(14), anchor="w", text="当前英雄", fill="#0AC8B9", font=f_sec)
            c.create_text(panel_w - pad - px(10), y + px(14), anchor="e", text=f"全英雄 #{my_rank}", fill="#94A3B8", font=f_sub)

            # Tier pill
            bx1 = pad + px(10)
            by1 = y + px(28)
            bx2 = bx1 + px(38)
            by2 = by1 + px(24)
            self._draw_rounded_rect_on(c, bx1, by1, bx2, by2, r=px(6), fill=t_bg, outline="")
            c.create_text((bx1 + bx2) // 2, (by1 + by2) // 2, text=my_tier, fill=t_fg, font=f_tier_lg)

            # Champion name & big winrate
            short_my = my_name if len(my_name) <= 6 else my_name[:6] + "…"
            c.create_text(bx2 + px(8), y + px(40), anchor="w", text=short_my, fill="#F0E6D2", font=f_name_lg)
            c.create_text(
                panel_w - pad - px(10), y + px(40), anchor="e",
                text=fmt_pct(my_wr), fill=winrate_color(my_wr, my_tier in ("OP", "T1")), font=f_wr_lg
            )

            # Best augment hint line
            hint = ("推荐海克斯: " + " · ".join(top_augs[:2])) if top_augs else "进入局内后将自动识别海克斯胜率"
            if len(hint) > 23:
                hint = hint[:23] + "…"
            c.create_text(pad + px(10), y + my_card_h - px(14), anchor="w", text=hint, fill="#C8AA6E", font=f_sub)
            y += my_card_h + px(10)

        # Helper to draw a compact champion tier row
        def draw_row(item, ry, show_swap=False, best_choice=False):
            tier = item.get("tier") or "T3"
            t_bg, t_fg = tier_colors(tier)
            wr = item.get("winRate") or 0
            nm = item.get("name") or ""
            is_me = bool(item.get("isMe"))
            better = bool(item.get("betterThanMine")) and show_swap
            diff = item.get("diff") or 0

            highlight = better or best_choice
            row_bg = "#102826" if highlight else ("#122036" if is_me else "#0C1526")
            row_bd = "#34D399" if highlight else ("#0AC8B9" if is_me else "#1E293B")
            self._draw_rounded_rect_on(
                c, pad, ry + 1, panel_w - pad, ry + row_h - 2, r=px(6),
                fill=row_bg, outline=row_bd, width=1
            )
            # Tier badge
            tx1 = pad + px(6)
            tx2 = tx1 + px(30)
            ty1 = ry + px(4)
            ty2 = ry + row_h - px(5)
            self._draw_rounded_rect_on(c, tx1, ty1, tx2, ty2, r=px(4), fill=t_bg, outline="")
            c.create_text((tx1 + tx2) // 2, (ty1 + ty2) // 2, text=tier, fill=t_fg, font=f_tier)

            # Name
            label = f"{nm} (我)" if is_me else nm
            if len(label) > 8:
                label = label[:8] + "…"
            c.create_text(tx2 + px(7), ry + row_h // 2, anchor="w", text=label, fill="#F0E6D2", font=f_name)

            if highlight:
                hint = "胜率最高" if best_choice else f"↑换 +{diff * 100:.1f}%"
                c.create_text(
                    panel_w - pad - px(68), ry + row_h // 2, anchor="e",
                    text=hint, fill="#34D399", font=f_tag
                )

            # Winrate
            c.create_text(
                panel_w - pad - px(8), ry + row_h // 2, anchor="e",
                text=fmt_pct(wr), fill=winrate_color(wr, highlight or tier == "OP"), font=f_wr
            )

        if personal:
            c.create_text(pad + px(2), y + sec_title_h // 2, anchor="w", text="我的可选英雄", fill="#0AC8B9", font=f_sec)
            y += sec_title_h
            best_rate = max(item["winRate"] for item in personal)
            for item in personal:
                draw_row(item, y, best_choice=len(personal) > 1 and item["winRate"] == best_rate)
                y += row_h
            y += px(8)

        # Bench champions sorted by win rate
        if bench_show:
            c.create_text(pad + px(2), y + sec_title_h // 2, anchor="w", text="备选骰子池（按胜率排序）", fill="#C8AA6E", font=f_sec)
            c.create_text(panel_w - pad - px(2), y + sec_title_h // 2, anchor="e", text=f"{len(bench)} 个可用", fill="#64748B", font=f_sub)
            y += sec_title_h
            for item in bench_show:
                draw_row(item, y, show_swap=True)
                y += row_h
            y += px(8)

        # Team champions
        if team_show:
            c.create_text(pad + px(2), y + sec_title_h // 2, anchor="w", text="我方阵容 T 度", fill="#94A3B8", font=f_sec)
            y += sec_title_h
            for item in team_show:
                draw_row(item, y, show_swap=False)
                y += row_h
            y += px(6)

        # Footer
        foot_txt = "10秒预览 · 按 F10 立即关闭" if is_preview else "自动跟随选人客户端 · 按 F10 隐藏"
        c.create_text(panel_w // 2, total_h - pad - footer_h // 2 + px(2), text=foot_txt, fill="#64748B", font=f_sub)

        if self.cs_force_visible or is_lol_client_foreground(self._get_cs_hwnd()):
            self._show_champ_select(reassert_topmost=True)
        else:
            self._hide_champ_select(clear_payload=False)

    def _poll_commands(self):
        try:
            while True:
                msg = self.cmd_queue.get_nowait()
                cmd = msg.get("cmd")
                if cmd == "quit":
                    self.root.destroy()
                    return
                elif cmd == "hide":
                    self._hide_window(clear_payload=True)
                elif cmd == "show":
                    self._render_cards(msg)
                elif cmd == "show_shop":
                    self._render_shop(msg)
                elif cmd == "keepalive":
                    if self.active_payload and (self.force_visible or is_game_foreground(self._get_hwnd())):
                        if not self.is_visible:
                            self._show_window(reassert_topmost=True)
                        else:
                            self._apply_click_through(reassert_topmost=False)
                elif cmd == "show_champ_select":
                    self._render_champ_select(msg)
                elif cmd == "hide_champ_select":
                    self._hide_champ_select(clear_payload=True)
        except queue.Empty:
            pass

        # Auto-hide/restore overlays with debounce (~540ms) when Alt-Tabbing out of LoL game / client
        self.fg_tick += 1
        if self.fg_tick >= 3:
            self.fg_tick = 0
            if self.active_payload and not self.force_visible:
                in_game = is_game_foreground(self._get_hwnd())
                if in_game:
                    # A quick Alt-Tab can change Z-order before the hide debounce fires.
                    if self.not_fg_streak or not self.is_visible:
                        self._show_window(reassert_topmost=True)
                    self.not_fg_streak = 0
                else:
                    self.not_fg_streak += 1
                    if self.is_visible and self.not_fg_streak >= 3:
                        self._hide_window(clear_payload=False)

            if self.cs_payload and not self.cs_force_visible:
                in_client = is_lol_client_foreground(self._get_cs_hwnd())
                if in_client:
                    self.cs_not_fg_streak = 0
                    if not self.cs_is_visible:
                        self._show_champ_select(reassert_topmost=True)
                else:
                    self.cs_not_fg_streak += 1
                    if self.cs_is_visible and self.cs_not_fg_streak >= 3:
                        self._hide_champ_select(clear_payload=False)

        self.root.after(60, self._poll_commands)

    def run(self):
        self.root.after(60, self._poll_commands)
        self.root.mainloop()


if __name__ == "__main__":
    app = HextechOverlay()
    app.run()
