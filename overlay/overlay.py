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

WM_HOTKEY = 0x0312
VK_F8 = 0x77
VK_F9 = 0x78
VK_F10 = 0x79

TRANSPARENT_COLOR = "#010203"


def emit(obj):
    try:
        sys.stdout.write(json.dumps(obj, ensure_ascii=False) + "\n")
        sys.stdout.flush()
    except Exception:
        pass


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


class HextechOverlay:
    def __init__(self):
        self.cmd_queue = queue.Queue()
        self.root = tk.Tk()
        self.root.overrideredirect(True)
        self.root.attributes("-topmost", True)
        self.root.attributes("-transparentcolor", TRANSPARENT_COLOR)
        self.root.configure(bg=TRANSPARENT_COLOR)

        self.screen_w = self.root.winfo_screenwidth()
        self.screen_h = self.root.winfo_screenheight()
        self.root.geometry(f"{self.screen_w}x{self.screen_h}+0+0")

        self.canvas = tk.Canvas(
            self.root,
            width=self.screen_w,
            height=self.screen_h,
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

    def _apply_click_through(self):
        try:
            user32 = ctypes.windll.user32
            hwnd = user32.GetParent(self.root.winfo_id()) or self.root.winfo_id()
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
        except Exception as e:
            emit({"warn": f"click-through setup failed: {e}"})

    def _start_stdin_reader(self):
        def reader():
            for raw in sys.stdin:
                line = raw.strip()
                if not line:
                    continue
                try:
                    self.cmd_queue.put(json.loads(line))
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

    def _render_cards(self, payload):
        self.canvas.delete("all")
        cards = payload.get("cards") or []
        if not cards:
            self.root.withdraw()
            return

        # Refresh screen size in case resolution changed
        sw = self.root.winfo_screenwidth()
        sh = self.root.winfo_screenheight()
        if sw != self.screen_w or sh != self.screen_h:
            self.screen_w, self.screen_h = sw, sh
            self.root.geometry(f"{sw}x{sh}+0+0")
            self.canvas.configure(width=sw, height=sh)

        champ_name = payload.get("championName") or ""
        is_preview = bool(payload.get("isPreview"))

        badge_w = 248
        badge_h = 122

        # Compute target rects above each recognized augment card
        placements = []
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

            x1 = int(anchor_cx - badge_w / 2)
            # Place cleanly ABOVE the augment title
            y1 = int(anchor_y - badge_h - 24)
            if y1 < 24:
                y1 = int(anchor_y + 48)

            x1 = max(16, min(sw - badge_w - 16, x1))
            y1 = max(16, min(sh - badge_h - 16, y1))
            placements.append([x1, y1, card])

        # Prevent horizontal overlap between adjacent badges
        placements.sort(key=lambda item: item[0])
        for i in range(1, len(placements)):
            prev_x = placements[i - 1][0]
            if placements[i][0] < prev_x + badge_w + 14:
                placements[i][0] = min(sw - badge_w - 16, prev_x + badge_w + 14)

        # Optional subtle top banner during preview or active detection
        banner_text = (
            f"海克斯大乱斗助手 · 悬浮窗预览（{champ_name} · 10秒后自动隐藏，按 F10 立即关闭）"
            if is_preview
            else f"海克斯大乱斗助手 · {champ_name} 实时胜率识别（F8 手动扫 / F10 隐藏）"
        )
        bx1 = max(20, int(sw / 2 - 260))
        bx2 = min(sw - 20, int(sw / 2 + 260))
        by1 = max(14, min(p[1] for p in placements) - 42)
        if by1 >= 12:
            self._draw_rounded_rect(
                bx1, by1, bx2, by1 + 30, r=10, fill="#09101E", outline="#C8AA6E", width=1
            )
            self.canvas.create_text(
                (bx1 + bx2) // 2,
                by1 + 15,
                text=banner_text,
                fill="#F0E6D2",
                font=("Microsoft YaHei UI", 10, "bold"),
            )

        for x1, y1, card in placements:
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
                    x1 - 4, y1 - 4, x2 + 4, y2 + 4, r=15, fill="", outline="#0AC8B9", width=3
                )
                self._draw_rounded_rect(
                    x1, y1, x2, y2, r=12, fill="#0A1E29", outline="#F5C518", width=2
                )
                self._draw_rounded_rect(
                    x1 + 10, y1 - 14, x2 - 10, y1 + 14, r=9, fill="#0AC8B9", outline="#F5C518", width=1
                )
                self.canvas.create_text(
                    (x1 + x2) // 2,
                    y1,
                    text="★ 胜率最高 · 推荐选这个",
                    fill="#070B14",
                    font=("Microsoft YaHei UI", 10, "bold"),
                )
            elif is_trap:
                self._draw_rounded_rect(
                    x1, y1, x2, y2, r=12, fill="#1E0C12", outline="#F87171", width=2
                )
                self.canvas.create_text(
                    x1 + 14,
                    y1 + 15,
                    anchor="w",
                    text=f"⚠ #{card.get('compareRank', 3)} 慎选/低胜率",
                    fill="#FCA5A5",
                    font=("Microsoft YaHei UI", 9, "bold"),
                )
            else:
                self._draw_rounded_rect(
                    x1, y1, x2, y2, r=12, fill="#0B1220", outline="#64748B", width=2
                )
                self.canvas.create_text(
                    x1 + 14,
                    y1 + 15,
                    anchor="w",
                    text=f"#{card.get('compareRank', 2)} {verdict or '备选'}",
                    fill="#CBD5E1",
                    font=("Microsoft YaHei UI", 9, "bold"),
                )

            # Rarity pill on top-right
            self.canvas.create_text(
                x2 - 12,
                y1 + (24 if is_best else 15),
                anchor="e",
                text=rarity_lbl,
                fill=rarity_color(rarity),
                font=("Microsoft YaHei UI", 9, "bold"),
            )

            # Augment name
            short_name = name if len(name) <= 10 else name[:10] + "…"
            self.canvas.create_text(
                x1 + 14,
                y1 + (38 if is_best else 36),
                anchor="w",
                text=short_name,
                fill="#F0E6D2",
                font=("Microsoft YaHei UI", 11, "bold"),
            )

            # Big Win Rate Number
            self.canvas.create_text(
                x1 + 14,
                y1 + 74,
                anchor="w",
                text=fmt_pct(wr),
                fill=winrate_color(wr, is_best),
                font=("Segoe UI", 22, "bold"),
            )

            # Lift + diff on the right side
            lift_color = "#34D399" if lift >= 0.01 else ("#F87171" if lift <= -0.02 else "#CBD5E1")
            self.canvas.create_text(
                x2 - 12,
                y1 + 66,
                anchor="e",
                text=f"增幅 {fmt_lift(lift)}",
                fill=lift_color,
                font=("Microsoft YaHei UI", 10, "bold"),
            )

            sub_right = f"登场 {fmt_pct(pick, 1)}" if is_best else f"差值 {fmt_lift(diff)}"
            self.canvas.create_text(
                x2 - 12,
                y1 + 86,
                anchor="e",
                text=sub_right,
                fill="#94A3B8",
                font=("Microsoft YaHei UI", 9),
            )

            # Bottom progress bar
            bar_x1 = x1 + 14
            bar_x2 = x2 - 14
            bar_y = y2 - 14
            self.canvas.create_rectangle(bar_x1, bar_y, bar_x2, bar_y + 5, fill="#1E293B", outline="")
            ratio = max(0.08, min(1.0, (wr - 0.35) * 3.1))
            fill_x2 = int(bar_x1 + (bar_x2 - bar_x1) * ratio)
            bar_fill = "#0AC8B9" if is_best else ("#EF4444" if is_trap else "#C8AA6E")
            self.canvas.create_rectangle(bar_x1, bar_y, fill_x2, bar_y + 5, fill=bar_fill, outline="")

            # Small pointer triangle pointing down to the game card below
            mid_x = (x1 + x2) // 2
            self.canvas.create_polygon(
                mid_x - 8, y2,
                mid_x + 8, y2,
                mid_x, y2 + 10,
                fill="#0AC8B9" if is_best else ("#F87171" if is_trap else "#64748B"),
                outline="",
            )

        self.root.deiconify()
        self.root.lift()
        self._apply_click_through()

    def _poll_commands(self):
        try:
            while True:
                msg = self.cmd_queue.get_nowait()
                cmd = msg.get("cmd")
                if cmd == "quit":
                    self.root.destroy()
                    return
                elif cmd == "hide":
                    self.canvas.delete("all")
                    self.root.withdraw()
                elif cmd == "show":
                    self._render_cards(msg)
        except queue.Empty:
            pass
        self.root.after(60, self._poll_commands)

    def run(self):
        self.root.after(60, self._poll_commands)
        self.root.mainloop()


if __name__ == "__main__":
    app = HextechOverlay()
    app.run()
