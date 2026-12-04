// GET /api/history — ECB Data Portal의 과거 영업일 기준환율. 직접 수집한 KST 일별 기록과는 별개 데이터다.
import { fetchUpstream } from './_lib/ecb.js';
import { guard, send } from './_lib/http.js';
import { classify } from '../js/core/engine.js';
import { addDays } from '../js/core/timezone.js';

const CURRENCIES = ['KRW', 'USD', 'JPY', 'CNY'];
const DAYS = 430; // 1년 + 이동평균·변동성 준비 구간

export function parseHistoryCsv(csv) {
  const lines = String(csv).trim().split(/\r?\n/);
  const head = lines[0].split(',');
  const [c, d, v] = ['CURRENCY', 'TIME_PERIOD', 'OBS_VALUE'].map((k) => head.indexOf(k));
  if (c < 0 || d < 0 || v < 0) throw new Error('이력 CSV 열 구성이 바뀌었습니다');
  const series = Object.fromEntries(CURRENCIES.map((k) => [k, []]));
  for (const line of lines.slice(1)) {
    const cells = line.split(','); // 사용하는 세 열은 따옴표가 있는 열보다 앞에 있다
    if (!series[cells[c]] || cells[v] === '' || cells[v] === 'NaN') continue; // 고시가 없는 날은 채우지 않는다
    if (!/^\d{4}-\d{2}-\d{2}$/.test(cells[d]) || !/^\d+(\.\d+)?$/.test(cells[v])) throw new Error('이력 값 형식이 바뀌었습니다');
    series[cells[c]].push([cells[d], Number(cells[v])]);
  }
  for (const k of CURRENCIES) {
    if (!series[k].length) throw new Error(`${k} 이력이 비어 있습니다`);
    series[k].sort((a, b) => a[0].localeCompare(b[0]));
  }
  return series;
}

export async function queryHistory({ fetchImpl, today = new Date().toISOString().slice(0, 10) } = {}) {
  const url = `https://data-api.ecb.europa.eu/service/data/EXR/D.${CURRENCIES.join('+')}.EUR.SP00.A?startPeriod=${addDays(today, -DAYS)}&format=csvdata`;
  const o = await fetchUpstream(url, { fetchImpl });
  const code = classify(o);
  if (code !== 'none') return { ok: false, error_code: code, detail: o.detail ?? `원천 응답 HTTP ${o.status}`, retry_after: o.headers?.['retry-after'] ?? null };
  try {
    return { ok: true, error_code: 'none', source_url: url, source_name: 'European Central Bank (ECB)', unit: '1 EUR당 통화 단위', last_modified: o.headers['last-modified'] ?? null, fetched_at: new Date().toISOString(), series: parseHistoryCsv(o.body) };
  } catch (e) {
    return { ok: false, error_code: 'schema_error', detail: e.message };
  }
}

export default async function handler(req, res) {
  if (!guard(req, res)) return;
  send(res, await queryHistory(), { cacheControl: 'public, max-age=60, s-maxage=900' });
}
