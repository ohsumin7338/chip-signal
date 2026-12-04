// GET /api/semiconductor — 미 연준 G.17 산업생산지수(계절조정, 2017=100, 월별). 주가가 아니다.
import { fetchUpstream } from './_lib/ecb.js';
import { guard, send } from './_lib/http.js';
import { classify } from '../js/core/engine.js';

const URL_G17 = 'https://www.federalreserve.gov/releases/g17/Current/ipdisk/ip_sa.txt';
const SERIES = { G3344: '반도체 및 기타 전자부품 (NAICS 3344)', B50001: '전체 산업생산' };
const FROM_YEAR = 2019;

export function parseG17(text) {
  const out = Object.fromEntries(Object.keys(SERIES).map((k) => [k, []]));
  for (const line of String(text).split(/\r?\n/)) {
    const m = /^"(G3344|B50001)"\s+(\d{4})((?:\s+-?\d+\.\d+)+)\s*$/.exec(line);
    if (!m || Number(m[2]) < FROM_YEAR) continue;
    m[3].trim().split(/\s+/).forEach((v, i) => out[m[1]].push([`${m[2]}-${String(i + 1).padStart(2, '0')}`, Number(v)]));
  }
  for (const k of Object.keys(out)) if (out[k].length < 13) throw new Error(`${k} 계열을 찾지 못했습니다`);
  return out;
}

export async function querySemiconductor({ fetchImpl } = {}) {
  const o = await fetchUpstream(URL_G17, { fetchImpl });
  const code = classify(o);
  if (code !== 'none') return { ok: false, error_code: code, detail: o.detail ?? `원천 응답 HTTP ${o.status}`, retry_after: o.headers?.['retry-after'] ?? null };
  try {
    return { ok: true, error_code: 'none', source_name: 'Board of Governors of the Federal Reserve System (US), G.17', source_url: URL_G17, unit: '지수 (2017=100)', labels: SERIES, last_modified: o.headers['last-modified'] ?? null, fetched_at: new Date().toISOString(), series: parseG17(o.body) };
  } catch (e) {
    return { ok: false, error_code: 'schema_error', detail: e.message };
  }
}

export default async function handler(req, res) {
  if (!guard(req, res)) return;
  send(res, await querySemiconductor(), { cacheControl: 'public, max-age=300, s-maxage=21600' });
}
