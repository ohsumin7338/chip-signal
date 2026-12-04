// 의존성 없는 SVG 차트. 크로스헤어 툴팁, 키보드 이동, 범례, 끝점 직접 라벨을 제공한다.
import { h, fill, fmtFixed, fmtSigned } from './ui.js';

const NS = 'http://www.w3.org/2000/svg';
const s = (tag, attrs = {}, text) => {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  if (text !== undefined) el.textContent = text;
  return el;
};

function niceTicks(min, max, count = 5) {
  if (min === max) { min -= 1; max += 1; }
  const raw = (max - min) / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((x) => x >= raw);
  const ticks = [];
  for (let t = Math.ceil(min / step) * step; t <= max + step * 1e-6; t += step) ticks.push(Number(t.toPrecision(12)));
  return { ticks, digits: Math.max(0, -Math.floor(Math.log10(step) + 1e-9)) + (step / 10 ** Math.floor(Math.log10(step)) === 2.5 ? 1 : 0) };
}

const observers = new WeakMap();

/**
 * @param {HTMLElement} host
 * @param {{kind?:'line'|'bar', labels:string[], series:{name:string,color:string,dash?:string,values:(number|null)[]}[], unit:string, digits?:number, height?:number, title:string}} spec
 */
export function renderChart(host, spec) {
  observers.get(host)?.disconnect();
  let lastWidth = 0;
  const ro = new ResizeObserver(() => {
    const w = Math.floor(host.clientWidth);
    if (w > 0 && w !== lastWidth) { lastWidth = w; draw(host, spec, w); }
  });
  observers.set(host, ro);
  ro.observe(host);
  if (host.clientWidth) { lastWidth = Math.floor(host.clientWidth); draw(host, spec, lastWidth); }
}

function draw(host, spec, W) {
  const { kind = 'line', labels, series, unit, digits = 2, height: H = 260, title } = spec;
  const all = series.flatMap((x) => x.values).filter((v) => v !== null && Number.isFinite(v));
  if (!all.length) { fill(host, h('p', { class: 'empty' }, '표시할 데이터가 없습니다')); return; }
  let min = Math.min(...all);
  let max = Math.max(...all);
  if (kind === 'bar') { min = Math.min(0, min); max = Math.max(0, max); }
  const pad = (max - min || Math.abs(max) || 1) * 0.06;
  min -= kind === 'bar' && min === 0 ? 0 : pad;
  max += kind === 'bar' && max === 0 ? 0 : pad;

  const m = { t: 10, r: kind === 'line' ? 74 : 14, b: 24, l: 56 };
  const iw = W - m.l - m.r;
  const ih = H - m.t - m.b;
  const n = labels.length;
  const band = iw / n;
  const x = kind === 'bar' ? (i) => m.l + band * (i + 0.5) : (i) => m.l + (n === 1 ? iw / 2 : (iw * i) / (n - 1));
  const y = (v) => m.t + ih - ((v - min) / (max - min)) * ih;

  const svg = s('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}`, role: 'img', tabindex: 0, 'aria-label': `${title}. ${labels[0]}부터 ${labels.at(-1)}까지. 좌우 화살표로 값을 읽을 수 있습니다.` });
  const { ticks, digits: td } = niceTicks(min, max, Math.max(3, Math.round(ih / 48)));
  for (const t of ticks) {
    svg.append(s('line', { x1: m.l, x2: m.l + iw, y1: y(t), y2: y(t), class: t === 0 && kind === 'bar' ? 'axis' : 'grid' }));
    svg.append(s('text', { x: m.l - 8, y: y(t) + 4, 'text-anchor': 'end', class: 'tick' }, fmtFixed(t, td)));
  }
  const step = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(iw / 96))));
  for (let i = n - 1; i >= 0; i -= step) {
    if (x(i) < m.l + 24 && i !== 0) break;
    svg.append(s('text', { x: x(i), y: H - 6, 'text-anchor': i === n - 1 && kind === 'line' ? 'end' : 'middle', class: 'tick' }, labels[i]));
  }

  if (kind === 'bar') {
    const bw = Math.max(1, Math.min(18, band - 2));
    series[0].values.forEach((v, i) => {
      if (v === null) return;
      const top = Math.min(y(v), y(0));
      svg.append(s('rect', { x: x(i) - bw / 2, y: top, width: bw, height: Math.max(1, Math.abs(y(v) - y(0))), rx: Math.min(2, bw / 3), class: v >= 0 ? 'bar-up' : 'bar-down' }));
    });
  } else {
    const ends = [];
    for (const sr of series) {
      let d = '';
      let pen = false;
      sr.values.forEach((v, i) => {
        if (v === null) { pen = false; return; }
        d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`;
        pen = true;
      });
      svg.append(s('path', { d, fill: 'none', stroke: sr.color, 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round', ...(sr.dash ? { 'stroke-dasharray': sr.dash } : {}) }));
      const i = sr.values.findLastIndex((v) => v !== null);
      if (i >= 0) ends.push({ sr, i, at: y(sr.values[i]) });
    }
    // 끝점 라벨이 겹치지 않도록 아래로 밀어 배치한다
    ends.sort((a, b) => a.at - b.at).reduce((prev, e) => { e.ly = Math.max(e.at, prev + 14); return e.ly; }, -Infinity);
    const over = ends.length ? Math.max(0, ends.at(-1).ly - (m.t + ih)) : 0;
    for (const e of ends) {
      svg.append(s('circle', { cx: x(e.i), cy: e.at, r: 4, fill: e.sr.color, class: 'ring' }));
      svg.append(s('text', { x: x(e.i) + 9, y: e.ly - over + 4, class: 'endlabel' }, e.sr.short ?? e.sr.name));
    }
  }

  const cursor = s('line', { y1: m.t, y2: m.t + ih, class: 'cursor', visibility: 'hidden' });
  const dots = kind === 'line' ? series.map((sr) => s('circle', { r: 4, fill: sr.color, class: 'ring', visibility: 'hidden' })) : [];
  svg.append(cursor, ...dots);

  const tip = h('div', { class: 'tip', hidden: true });
  const show = (i) => {
    svg.dataset.i = i;
    cursor.setAttribute('x1', x(i)); cursor.setAttribute('x2', x(i)); cursor.setAttribute('visibility', 'visible');
    series.forEach((sr, k) => {
      const v = sr.values[i];
      if (!dots[k]) return;
      dots[k].setAttribute('visibility', v === null ? 'hidden' : 'visible');
      if (v !== null) { dots[k].setAttribute('cx', x(i)); dots[k].setAttribute('cy', y(v)); }
    });
    fill(tip, h('div', { class: 'tip-date' }, labels[i]), series.map((sr) => {
      const key = h('i', { class: 'key' });
      key.style.background = sr.color;
      const v = sr.values[i];
      return h('div', { class: 'tip-row' }, kind === 'line' && key, h('b', {}, v === null ? '표본 부족' : `${kind === 'bar' ? fmtSigned(v, digits) : fmtFixed(v, digits)} ${unit}`), h('span', {}, sr.name));
    }));
    tip.hidden = false;
    const tw = tip.offsetWidth;
    tip.style.left = `${x(i) + 14 + tw > W ? Math.max(0, x(i) - 14 - tw) : x(i) + 14}px`;
    tip.style.top = `${m.t + 4}px`;
  };
  const hide = () => { tip.hidden = true; cursor.setAttribute('visibility', 'hidden'); dots.forEach((d) => d.setAttribute('visibility', 'hidden')); };
  const clamp = (i) => Math.max(0, Math.min(n - 1, i));
  svg.addEventListener('pointermove', (e) => {
    const px = e.clientX - svg.getBoundingClientRect().left - m.l;
    show(clamp(kind === 'bar' ? Math.floor(px / band) : Math.round((px / iw) * (n - 1))));
  });
  svg.addEventListener('pointerleave', hide);
  svg.addEventListener('focus', () => show(n - 1));
  svg.addEventListener('blur', hide);
  svg.addEventListener('keydown', (e) => {
    const move = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!move) return;
    e.preventDefault();
    show(clamp(Number(svg.dataset.i ?? n - 1) + move));
  });

  const legend = series.length > 1 && h('div', { class: 'legend' }, series.map((sr) => {
    const key = h('i', { class: 'key' });
    key.style.background = sr.color;
    return h('span', {}, key, sr.name);
  }));
  fill(host, legend, h('div', { class: 'plot' }, svg, tip));
}

/** 작은 추세선. 정확한 값은 옆의 숫자가 전달하므로 장식으로 취급한다. */
export function sparkline(values, { w = 64, hgt = 20 } = {}) {
  const min = Math.min(...values);
  const span = Math.max(...values) - min || 1;
  const d = values.map((v, i) => `${i ? 'L' : 'M'}${((i / (values.length - 1)) * (w - 2) + 1).toFixed(1)} ${(hgt - 2 - ((v - min) / span) * (hgt - 4)).toFixed(1)}`).join('');
  const svg = s('svg', { width: w, height: hgt, 'aria-hidden': 'true', class: 'spark' });
  svg.append(s('path', { d, fill: 'none', 'stroke-width': 1.5 }));
  return svg;
}
