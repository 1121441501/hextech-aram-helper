import type {
  ChampionDetailResponse,
  CompareResponse,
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

export function fetchOverview(refresh = false): Promise<OverviewResponse> {
  return requestJson<OverviewResponse>(`/api/overview${refresh ? '?refresh=1' : ''}`);
}

export function fetchChampionDetail(
  championId: number,
  refresh = false
): Promise<ChampionDetailResponse> {
  return requestJson<ChampionDetailResponse>(
    `/api/champions/${championId}${refresh ? '?refresh=1' : ''}`
  );
}

export function compareAugments(payload: {
  championId: number | null;
  augmentIds: number[];
  round: number | null;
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

export function triggerRefresh(): Promise<{ ok: boolean; patch: string; updatedAt: string }> {
  return requestJson('/api/refresh', { method: 'POST' });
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
  status: OcrStatus;
}> {
  return requestJson('/api/ocr/scan-once', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ championId }),
  });
}

export function testOcrOverlay(championId?: number | null): Promise<{
  ok: boolean;
  status: OcrStatus;
}> {
  return requestJson('/api/ocr/test-overlay', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ championId, durationMs: 10000 }),
  });
}

export function clearOcrOverlay(): Promise<OcrStatus> {
  return requestJson<OcrStatus>('/api/ocr/clear', { method: 'POST' });
}
