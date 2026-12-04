// 시간대 계산. ISO 문자열을 잘라 날짜를 만들지 않고 항상 Intl로 변환한다.
export const RECORD_TZ = 'Asia/Seoul';

const cache = new Map();
function partsIn(tz, date) {
  if (!cache.has(tz)) {
    cache.set(tz, new Intl.DateTimeFormat('en-US', {
      timeZone: tz, hourCycle: 'h23', weekday: 'short',
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit'
    }));
  }
  return Object.fromEntries(cache.get(tz).formatToParts(date).map((p) => [p.type, p.value]));
}

export function dateIn(tz, iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) throw new TypeError('valid ISO-8601 date-time required');
  const p = partsIn(tz, date);
  return `${p.year}-${p.month}-${p.day}`;
}

export const kstDate = (iso) => dateIn(RECORD_TZ, iso);

export function formatKst(iso) {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  const p = partsIn(RECORD_TZ, date);
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}:${p.second} KST`;
}

// formatKst의 역변환. 화면에 찍힌 글자를 다시 시각으로 읽어 대조할 때 쓴다(초 단위).
export function parseKst(text) {
  const m = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2}) KST$/.exec(String(text).trim());
  return m ? new Date(`${m[1]}T${m[2]}+09:00`).toISOString() : null;
}

export function addDays(ymd, n) {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10); // UTC 자정 기준 달력 연산이므로 안전하다
}

function easterSunday(y) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100;
  const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mon = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return `${y}-${String(mon).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

// ECB 기준환율은 TARGET 영업일에 고시된다. 휴무: 1/1, 성금요일, 부활절 월요일, 5/1, 12/25, 12/26
export function isTargetDay(ymd) {
  const dow = new Date(`${ymd}T00:00:00Z`).getUTCDay();
  if (dow === 0 || dow === 6) return false;
  const md = ymd.slice(5);
  if (['01-01', '05-01', '12-25', '12-26'].includes(md)) return false;
  const easter = easterSunday(Number(ymd.slice(0, 4)));
  return ymd !== addDays(easter, -2) && ymd !== addDays(easter, 1);
}

// 다음 고시 예정 시각(프랑크푸르트 16:00 전후). 실제 고시 시각은 ECB 사정으로 달라질 수 있다.
export function nextEcbPublication(nowIso) {
  const now = new Date(nowIso);
  let day = dateIn('Europe/Berlin', nowIso);
  for (let i = 0; i < 12; i += 1, day = addDays(day, 1)) {
    if (!isTargetDay(day)) continue;
    for (const offset of ['+01:00', '+02:00']) {
      const at = new Date(`${day}T16:00:00${offset}`);
      if (partsIn('Europe/Berlin', at).hour === '16' && at > now) return at.toISOString();
    }
  }
  return null;
}
