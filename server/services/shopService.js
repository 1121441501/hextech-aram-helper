import fs from 'node:fs/promises';
import path from 'node:path';
import { runtime } from './runtime.js';

// OCR often splits a Chinese label into individual characters, or joins
// multiple tabs. Locate each match within the same spans as the card reader.
const labels = {
  recommended: /[推惟]荐(?!三件套)|recommended/,
  all: /(?:所有|全部)(?:物品|装备)|allitems/,
  sets: /配装方案|装备方案|物品套装|装备套装|itemsets/,
  craft: /可合成|合成路线|合成路径|合成所需|buildsinto/,
  search: /点击.{0,5}搜索|搜索物品|搜索装备|clickheretosearch/,
  common: /选择一件装备以合成|常用物品|常用装备|常见出装|常用配装|frequentlybought/,
  sell: /出售|卖出|sell/,
  undo: /撤销|撤消|撤回|undo/,
  buy: /购买|purchase/,
};

export function findShopAnchor(spans, screenW, screenH) {
  const found = {};
  for (const span of spans) {
    const { x, y } = span.box;
    if (y > screenH * 0.5 && x < screenW * 0.18) continue; // chat
    for (const [key, pattern] of Object.entries(labels)) {
      const match = span.normText.match(pattern);
      if (match && !found[key]) found[key] = span.boxAt(match.index, match[0].length);
    }
  }

  const { recommended, all, sets, craft, search, common, sell, undo, buy } = found;
  const tabs = [recommended, all, sets, craft].filter((b) => b && b.y < screenH * 0.48);
  const aligned = (a, b) => b && Math.abs(a.y - b.y) < screenH * 0.033 && a.x <= b.x;
  const actions = sell && aligned(sell, undo) && sell.y > screenH * 0.5;
  // A single "推荐", an item tooltip or a chat message must not open the shop.
  const tab = tabs.find((a, i) => tabs.slice(i + 1).some((b) => aligned(a, b)) ||
    (search && Math.abs(search.y - a.y) < screenH * 0.14) ||
    (common && common.y > a.y) || actions ||
    (a === craft && sell && buy && aligned(sell, buy) && sell.y > screenH * 0.5));
  if (!tab && !(actions && (aligned(undo, buy) || search || common))) return null;

  // Approximate the first tab if its text is highlighted or obscured.
  const ref = tab || search;
  const dx = !tab ? 0 : tab === all ? 0.115 : tab === sets ? 0.24 : tab === craft ? 0.58 : 0;
  return {
    x: Math.round(ref ? Math.max(0, ref.x - dx * screenH) : screenW * 0.24),
    y: Math.round(ref ? Math.max(0, ref.y - (tab ? 0 : 0.05 * screenH)) : screenH * 0.17),
    w: tab && recommended === tab ? tab.w : Math.round(screenH * 0.034),
    h: ref?.h || Math.round(screenH * 0.017),
  };
}

export function stableBox(box, previous, screenH) {
  const tolerance = Math.max(4, screenH * 0.005);
  return box && previous && ['x', 'y', 'w', 'h'].every((key) =>
    Math.abs(box[key] - previous[key]) <= tolerance) ? previous : box;
}

export function locateBoots(boots, frame, spans, anchor, previous) {
  const { screenH, bootBoxes = [] } = frame;
  return boots.map((boot) => {
    const icon = bootBoxes.find((b) => b.id === boot.id && b.y >= anchor.y);
    let box;
    if (icon) {
      const { x, y, w, h } = icon;
      box = { x, y, w, h };
    } else {
      // An expanded item or search result may show its name even if the icon
      // is obscured. Ignore the fallback list to the left of the shop.
      const span = spans.find((s) => s.box.y > anchor.y && s.box.x >= anchor.x - screenH * 0.04 &&
        s.normText.includes(boot.name) && !s.rawText.includes('%'));
      if (span) box = span.boxAt(span.normText.indexOf(boot.name), boot.name.length);
    }
    if (!box) return boot;
    const prev = previous?.find((b) => b.id === boot.id);
    return { ...boot, box: stableBox(box, prev?.box, screenH) };
  });
}

// Use fixed CDN origins and numeric IDs, never a path or URL supplied by the
// client. Failed downloads leave the text/side-list fallback fully usable.
export async function loadBootTemplates(ddv, boots) {
  if (!/^\d+\.\d+\.\d+$/.test(ddv)) return [];
  const dir = path.join(runtime.cacheDir, 'shop', ddv);
  await fs.mkdir(dir, { recursive: true });
  const results = await Promise.all(boots.map(async ({ id }) => {
    if (!/^\d+$/.test(id)) return;
    const file = path.join(dir, id + '.png');
    const stat = await fs.stat(file).catch(() => null);
    if (stat?.size) return { id, path: file };
    for (const base of ['https://game.gtimg.cn/images/lol/act/img/item/',
      'https://ddragon.leagueoflegends.com/cdn/' + ddv + '/img/item/']) {
      try {
        const res = await fetch(base + id + '.png', { signal: AbortSignal.timeout(4000) });
        if (!res.ok) continue;
        const png = Buffer.from(await res.arrayBuffer());
        if (png.length > 256 * 1024 || png.readUInt32BE(0) !== 0x89504e47) continue;
        await fs.writeFile(file, png);
        return { id, path: file };
      } catch {
        // Try the other CDN, without blocking the scan loop.
      }
    }
  }));
  return results.filter(Boolean);
}
