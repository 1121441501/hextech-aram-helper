"""
Non-invasive, click-through, transparent always-on-top Windows overlay
for Hextech ARAM (ARAM: Mayhem) Augment Win Rate display.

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

        self._start_stdin_reader()
        start_hotkey_listener()
        emit({"ready": True, "screenW": self.screen_w, "screenH": self.screen_h})

    def _get_hwnd(self):
        try:
            user32 = ctypes.windll.user32
            return user32.GetParent(self.root.winfo_id()) or self.root.winfo_id()
        except Exception:
            return 0

    def _apply_click_through(self):
        try:
            user32 = ctypes.windll.user32
            hwnd = self._get_hwnd()
            if not hwnd:
                return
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
            user32.SetWindowPos(
                hwnd,
                HWND_TOPMOST,
                0,
                0,
                0,
                0,
                SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
            )
            # Exclude this overlay from desktop screen capture on Win10 2004+ / Win11
            if supports_exclude_from_capture():
                user32.SetWindowDisplayAffinity(hwnd, WDA_EXCLUDEFROMCAPTURE)
        except Exception as e:
            emit({"warn": f"click-through setup failed: {e}"})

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

    def _draw_rounded_rect(self, x1, y1, x2, y2, r=12, **kwargs):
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
        return self.canvas.create_polygon(points, smooth=True, **kwargs)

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

    def _show_window(self):
        # Ensure WS_EX_NOACTIVATE is set BEFORE mapping so showing never steals focus from LoL
        self._apply_click_through()
        if not self.is_visible:
            self.root.deiconify()
        self.root.update_idletasks()
        try:
            user32 = ctypes.windll.user32
            hwnd = self._get_hwnd()
            if hwnd:
                user32.ShowWindow(hwnd, SW_SHOWNOACTIVATE)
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
        self._apply_click_through()
        self.is_visible = True
        self.not_fg_streak = 0
        if self.current_bounds:
            emit({"event": "bounds", "visible": True, "bounds": self.current_bounds})

    def _render_cards(self, payload):
        cards = payload.get("cards") or []
        if not cards:
            self._hide_window(clear_payload=True)
            return

        # Compute stable render key so identical cards at near-identical positions never flicker or jump
        is_preview = bool(payload.get("isPreview"))
        force_visible = bool(payload.get("forceVisible")) or is_preview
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

        badge_w = px(276)
        badge_h = px(132)
        gap_x = px(16)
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
        if self.last_render_key == render_key and self.active_payload is not None:
            self.force_visible = force_visible
            self.is_preview = is_preview
            if force_visible or is_game_foreground(self._get_hwnd()):
                if not self.is_visible:
                    self._show_window()
                else:
                    # Keep topmost Z-order refreshed without redrawing
                    self._apply_click_through()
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
            self._show_window()
        else:
            self._hide_window(clear_payload=False)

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
                elif cmd == "keepalive":
                    if self.active_payload and (self.force_visible or is_game_foreground(self._get_hwnd())):
                        if not self.is_visible:
                            self._show_window()
                        else:
                            self._apply_click_through()
        except queue.Empty:
            pass

        # Auto-hide/restore non-preview, non-forced overlay with debounce (~540ms) when Alt-Tabbing out of LoL
        self.fg_tick += 1
        if self.fg_tick >= 3:
            self.fg_tick = 0
            if self.active_payload and not self.force_visible:
                in_game = is_game_foreground(self._get_hwnd())
                if in_game:
                    self.not_fg_streak = 0
                    if not self.is_visible:
                        self._show_window()
                else:
                    self.not_fg_streak += 1
                    if self.is_visible and self.not_fg_streak >= 3:
                        self._hide_window(clear_payload=False)

        self.root.after(60, self._poll_commands)

    def run(self):
        self.root.after(60, self._poll_commands)
        self.root.mainloop()


if __name__ == "__main__":
    app = HextechOverlay()
    app.run()
