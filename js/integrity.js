// 정합성 검사: 세 계층을 각각 따로 읽어 비교한다.
//  ① 원본  — 보관한 원본 XML 바이트를 DOMParser로 다시 해석(저장값을 참조하지 않음)
//  ② 저장  — IndexedDB 또는 공개 JSON에서 다시 읽은 9필드
//  ③ 화면  — 실제로 렌더링된 글자를 DOM에서 읽어 되돌린 값
import { $, parseValue, parseKst, formatKst, sha256Hex } from './ui.js';
import { SIGNAL } from './core/signal.js';
import { kstDate } from './core/timezone.js';

export function readRaw(xml, currency = SIGNAL.currency) {
  const doc = new DOMParser().parseFromString(xml, 'text/xml');
  const cubes = [...doc.getElementsByTagName('*')].filter((e) => e.localName === 'Cube');
  const rate = cubes.find((e) => e.getAttribute('currency') === currency)?.getAttribute('rate') ?? null;
  const sender = [...doc.getElementsByTagName('*')].find((e) => e.localName === 'name')?.textContent ?? null;
  return { rate, sender, reference_date: cubes.find((e) => e.hasAttribute('time'))?.getAttribute('time') ?? null };
}

const sec = (iso) => (iso ? Math.floor(Date.parse(iso) / 1000) : null);

/** @param {{reading:object, rawBody:string|null, rawSha:string|null, source:object|null, attempt:object|null, screen:Element|null}} input */
export async function inspect({ reading, rawBody, rawSha, source, attempt, screen }) {
  const raw = rawBody ? readRaw(rawBody) : null;
  const bytesOk = rawBody && rawSha ? (await sha256Hex(new TextEncoder().encode(rawBody))) === rawSha : null;
  const scr = (f) => $(`[data-f="${f}"]`, screen ?? document.createElement('i'))?.textContent.trim() ?? null;
  const row = (name, from, rawText, stored, shown, rawOk, shownOk) => ({
    name, from, raw: rawText, stored, shown,
    ok: rawOk === null || shownOk === null || shown === null ? null : rawOk && shownOk
  });
  const lm = source?.last_modified ?? null;
  const lmIso = lm && !Number.isNaN(Date.parse(lm)) ? new Date(lm).toISOString() : null;
  const url = screen ? $('[data-f="source_url"]', screen)?.getAttribute('href') ?? null : null;

  const rows = [
    row('지표 ID', '공급자 설정(통화 KRW)', raw ? `Cube[currency=${SIGNAL.currency}]` : null, reading.signal_id, scr('signal_id'), raw ? raw.rate !== null && reading.signal_id === SIGNAL.signal_id : null, scr('signal_id') === reading.signal_id),
    row('값', `Cube[@currency="${SIGNAL.currency}"]/@rate`, raw?.rate ?? null, reading.normalized_value, scr('normalized_value'), raw ? Number(raw.rate) === reading.normalized_value : null, parseValue(scr('normalized_value')) === reading.normalized_value),
    row('단위', '1 EUR당 통화 단위 → KRW/EUR', raw ? `${SIGNAL.currency} per EUR` : null, reading.unit, scr('unit'), raw ? reading.unit === `${SIGNAL.currency}/EUR` : null, scr('unit') === reading.unit),
    row('출처', 'gesmes:Sender/gesmes:name', raw?.sender ?? null, reading.source_name, scr('source_name'), raw ? Boolean(raw.sender) && reading.source_name.includes(raw.sender) : null, scr('source_name') === reading.source_name),
    row('출처 URL', '서버에 고정된 요청 주소', SIGNAL.source_url, reading.source_url, url, reading.source_url === SIGNAL.source_url, url === reading.source_url),
    row('원천 고시 시각', 'HTTP Last-Modified', lm, reading.source_time, scr('source_time'), lmIso === null ? null : lmIso === reading.source_time, sec(parseKst(scr('source_time'))) === sec(reading.source_time) && reading.source_time !== null),
    row('조회 시각', '서버의 응답 수신 완료 시각', attempt?.finished_at ?? null, reading.fetched_at, scr('fetched_at'), attempt ? attempt.finished_at === reading.fetched_at : null, sec(parseKst(scr('fetched_at'))) === sec(reading.fetched_at)),
    row('기준 시간대', '과제 계약', 'Asia/Seoul', reading.record_timezone, scr('record_timezone'), reading.record_timezone === 'Asia/Seoul', scr('record_timezone') === reading.record_timezone),
    row('KST 조회 날짜', '조회 시각을 Asia/Seoul로 변환', attempt ? kstDate(attempt.finished_at) : null, reading.record_date, scr('record_date'), attempt ? kstDate(attempt.finished_at) === reading.record_date : null, scr('record_date') === reading.record_date)
  ];
  const ok = bytesOk === null || rows.some((r) => r.ok === null) ? (rows.some((r) => r.ok === false) || bytesOk === false ? false : null) : bytesOk && rows.every((r) => r.ok);
  return { ok, rows, bytesOk, reference_date: raw?.reference_date ?? null, at: new Date().toISOString() };
}
export { formatKst };
