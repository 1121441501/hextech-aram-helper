"""Run with python -m unittest overlay.test_shop. No game or visible window needed."""

from itertools import combinations
import tkinter as tk
import unittest
from unittest.mock import Mock

from overlay.overlay import HextechOverlay, _shop_layout


def intersects(a, b):
    return a[0] < b[2] and a[2] > b[0] and a[1] < b[3] and a[3] > b[1]


class ShopOverlayTests(unittest.TestCase):
    def test_dense_grids_preserve_all_shoes_without_covering_icons(self):
        for sw, sh in [(1280, 720), (1920, 1080), (3440, 1440), (3840, 2160)]:
            def px(value):
                return round(value * max(0.8, sh / 1080))

            for columns in (1, 2, 3, 7):
                for size in (px(28), px(44), px(60)):
                    with self.subTest(screen=sw, columns=columns, size=size):
                        boots, icons = [], []
                        for i in range(7):
                            x = round(sw * 0.15) + (i % columns) * (size + px(4))
                            y = round(sh * 0.35) + (i // columns) * (size + px(4))
                            icons.append((x, y, x + size, y + size))
                            boots.append({"id": i, "box": dict(x=x, y=y, w=size, h=size)})
                        header, badges, panel, listed = _shop_layout(sw, sh, {}, boots, px)
                        self.assertCountEqual([b for b, _ in badges] + listed, boots)
                        if columns <= 2:
                            self.assertEqual(len(badges), len(boots))
                        regions = [header] + [area for _, area in badges] + ([panel] if panel else [])
                        for area in regions:
                            self.assertTrue(0 <= area[0] < area[2] <= sw and 0 <= area[1] < area[3] <= sh)
                            self.assertFalse(any(intersects(area, icon) for icon in icons))
                        self.assertFalse(any(intersects(a, b) for a, b in combinations(regions, 2)))

    def test_render_preview_and_replace_augment_content(self):
        # Only evaluate canvas geometry. Do not register hotkeys or map any windows.
        app = HextechOverlay.__new__(HextechOverlay)
        app.root = tk.Tk()
        app.root.withdraw()
        self.addCleanup(app.root.destroy)
        app.canvas = tk.Canvas(app.root)
        app._show_window = Mock()
        app.last_render_key = None
        app.is_visible = False
        app.canvas.create_text(0, 0, text="旧强化")
        app._render_shop({
            "cmd": "show_shop", "isPreview": True, "championName": "阿狸",
            "build": {"items": ["影焰", "拉巴顿的灭世帽", "虚空之杖"], "winRate": 0.533, "games": 1222},
            "boots": [
                {"name": "法师之靴", "winRate": 0.524, "box": dict(x=410, y=420, w=48, h=48)},
                {"name": "水银之靴", "winRate": 0.77, "lowSample": True},
                {"name": "疾行之靴", "winRate": None},
            ],
        })
        app._show_window.assert_called_once()
        texts = {app.canvas.itemcget(i, "text"): app.canvas.itemcget(i, "fill")
                 for i in app.canvas.find_all() if app.canvas.type(i) == "text"}
        self.assertNotIn("旧强化", texts)
        self.assertIn("组合胜率 53.3%   ·   1,222 场", texts)
        self.assertIn("—", texts)
        self.assertEqual(texts["52.4%"], "#34D399")
        self.assertNotEqual(texts["77.0%*"], "#34D399")
        self.assertIsNone(app.current_bounds)
        app._hide_window(clear_payload=True)
        self.assertFalse(app.canvas.find_all())
        self.assertIsNone(app.active_payload)
