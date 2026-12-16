import type {
  ChampionDetailResponse,
  CompareResponse,
  DataBand,
  LcuConfig,
  LcuStatus,
  OcrStatus,
  OverviewResponse,
} from './types';

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
    throw new Error(err.error || err.detail || `请求失败 (${res.status})`);
  }
  return res.json();
}

export function fetchOverview(refresh = false, band: DataBand = 'all'): Promise<OverviewResponse> {
  const params = new URLSearchParams();
  if (refresh) params.set('refresh', '1');
  if (band) params.set('band', band);
  return requestJson<OverviewResponse>(`/api/overview?${params.toString()}`);
}

export function fetchChampionDetail(
  championId: number,
  refresh = false,
  band: DataBand = 'all'
): Promise<ChampionDetailResponse> {
  const params = new URLSearchParams();
  if (refresh) params.set('refresh', '1');
  if (band) params.set('band', band);
  return requestJson<ChampionDetailResponse>(
    `/api/champions/${championId}?${params.toString()}`
  );
}

export function compareAugments(payload: {
  championId: number | null;
  augmentIds: number[];
  round: number | null;
  band?: DataBand;
}): Promise<CompareResponse> {
  return requestJson<CompareResponse>('/api/compare', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function fetchLcuStatus(): Promise<LcuStatus> {
  return requestJson<LcuStatus>('/api/lcu/status');
}

export function setLcuDemo(enabled: boolean): Promise<LcuStatus> {
  return requestJson<LcuStatus>('/api/lcu/demo', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ enabled }),
  });
}

export function triggerRefresh(band: DataBand = 'all'): Promise<{ ok: boolean; patch: string; updatedAt: string }> {
  return requestJson('/api/refresh', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ band }),
  });
}

export function fetchLcuConfig(): Promise<LcuConfig> {
  return requestJson<LcuConfig>('/api/lcu/config');
}

export function updateLcuConfig(payload: {
  lolPath?: string;
  enabled?: boolean;
}): Promise<{ config: LcuConfig; status: LcuStatus }> {
  return requestJson('/api/lcu/config', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function fetchOcrStatus(): Promise<OcrStatus> {
  return requestJson<OcrStatus>('/api/ocr/status');
}

export function updateOcrContext(payload: {
  championId?: number | null;
  round?: number | null;
  band?: DataBand;
}): Promise<OcrStatus> {
  return requestJson<OcrStatus>('/api/ocr/context', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function startOcrAuto(payload?: {
  championId?: number | null;
  round?: number | null;
  band?: DataBand;
}): Promise<OcrStatus> {
  return requestJson<OcrStatus>('/api/ocr/start', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload || {}),
  });
}

export function stopOcrAuto(closeOverlay = true): Promise<OcrStatus> {
  return requestJson<OcrStatus>('/api/ocr/stop', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ closeOverlay }),
  });
}

export function scanOcrOnce(championId?: number | null): Promise<{
  detectedCards: OcrStatus['detectedCards'];
  elapsedMs?: number;
  message?: string;
  busy?: boolean;
  status: OcrStatus;
}> {
  return requestJson('/api/ocr/scan-once', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ championId }),
  });
}

export function testOcrOverlay(championId?: number | null, band?: DataBand): Promise<{
  ok: boolean;
  status: OcrStatus;
}> {
  return requestJson('/api/ocr/test-overlay', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ championId, band, durationMs: 10000 }),
  });
}

export function clearOcrOverlay(): Promise<OcrStatus> {
  return requestJson<OcrStatus>('/api/ocr/clear', { method: 'POST' });
}

export function setShopOverlay(enabled: boolean): Promise<OcrStatus> {
  return requestJson('/api/ocr/shop', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ enabled }),
  });
}

export function testShopOverlay(championId: number, band: DataBand): Promise<{
  ok: boolean;
  status: OcrStatus;
}> {
  return requestJson('/api/ocr/shop/preview', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ championId, band, durationMs: 10000 }),
  });
}

export function setChampSelectOverlay(enabled: boolean): Promise<OcrStatus> {
  return requestJson<OcrStatus>('/api/ocr/champ-select-overlay', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ enabled }),
  });
}

export function testChampSelectOverlay(band?: DataBand): Promise<{
  ok: boolean;
  status: OcrStatus;
}> {
  return requestJson('/api/ocr/test-champ-select-overlay', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ band, durationMs: 10000 }),
  });
}
