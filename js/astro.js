// 月齢と日の入り（電波がなくても計算で出す）

const SYNODIC = 29.530588853;
const NEW_MOON_REF = Date.UTC(2000, 0, 6, 18, 14) / 86400000; // 2000-01-06 18:14 UTC の新月

// 月齢（その日の21時ごろ、日本時間）
export function moonAge(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const t = Date.UTC(y, m - 1, d, 12, 0) / 86400000; // 21時JST = 12時UTC
  let a = (t - NEW_MOON_REF) % SYNODIC;
  if (a < 0) a += SYNODIC;
  return a;
}

export function moonName(age) {
  if (age < 1.5 || age > 28.0) return '新月';
  if (age < 6.4) return '三日月のころ';
  if (age < 8.9) return '上弦';
  if (age < 13.8) return '満月に向かう';
  if (age < 16.3) return '満月';
  if (age < 21.1) return '満月を過ぎた';
  if (age < 23.6) return '下弦';
  return '新月に向かう';
}

// 灯火採集の目安（明るい月夜ほど虫が集まりにくいと言われる）
export function moonLightNote(age) {
  const lit = (1 - Math.cos(2 * Math.PI * age / SYNODIC)) / 2;
  if (lit < 0.25) return '月明かりが少ない（灯火向き）';
  if (lit > 0.75) return '月明かりが強い';
  return '';
}

// 月の形の小さな絵（SVG）
export function moonSvg(age, size = 14) {
  const r = 10, p = age / SYNODIC;           // 0 新月 → 0.5 満月 → 1 新月
  const lit = (1 - Math.cos(2 * Math.PI * p)) / 2;
  const waxing = p < 0.5;
  // 明るい部分の右端（満ちていくときは右側が明るい）
  const k = Math.cos(2 * Math.PI * p) * r;   // 明暗境界の楕円の半径（符号つき）
  const sweepOuter = waxing ? 1 : 0;
  const d = `M0 ${-r} A${r} ${r} 0 0 ${sweepOuter} 0 ${r} A${Math.abs(k)} ${r} 0 0 ${(k > 0) === waxing ? 0 : 1} 0 ${-r}Z`;
  return `<svg class="moon" width="${size}" height="${size}" viewBox="-11 -11 22 22" aria-label="月齢${age.toFixed(1)}"><circle r="${r}" fill="#2b3442" stroke="#8a93a3" stroke-width="1"/>${lit > 0.02 ? `<path d="${d}" fill="#f4e7a1"/>` : ''}</svg>`;
}

// 日の出・日の入り（NOAA の簡易式）。戻り値はその地点の時刻 "HH:MM"（日本時間）
export function sunTimes(dateStr, lat, lon) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const rad = Math.PI / 180;
  const N = Math.floor((Date.UTC(y, m - 1, d) - Date.UTC(y, 0, 0)) / 86400000);
  const g = 2 * Math.PI / 365 * (N - 1);
  const eqt = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const decl = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
  const cosH = (Math.cos(90.833 * rad) / (Math.cos(lat * rad) * Math.cos(decl))) - Math.tan(lat * rad) * Math.tan(decl);
  if (cosH > 1 || cosH < -1) return { rise: '', set: '' };
  const H = Math.acos(cosH) / rad;
  const fmt = minUTC => { let t = Math.round(minUTC + 9 * 60); t = ((t % 1440) + 1440) % 1440; return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`; };
  return { rise: fmt(720 - 4 * (lon + H) - eqt), set: fmt(720 - 4 * (lon - H) - eqt) };
}
