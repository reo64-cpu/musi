// 表記まわりの共通関数（ブラウザとNodeの両方で使う）

export const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];

// "2026-07-18" → {y,m,d}
export function parseDate(s) {
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s || '');
  return m ? { y: +m[1], m: +m[2], d: +m[3] } : null;
}

// "2026-07-18" → "2026.VII.18"
export function romanDate(s) {
  const p = parseDate(s);
  return p ? `${p.y}.${ROMAN[p.m - 1]}.${p.d}` : '';
}

// 期間 "2026.VII.10–VII.17"、年をまたぐと "2026.XII.28–2027.I.5"
export function romanRange(a, b) {
  const p = parseDate(a), q = parseDate(b);
  if (!p) return romanDate(b);
  if (!q || a === b) return romanDate(a);
  const tail = p.y === q.y ? `${ROMAN[q.m - 1]}.${q.d}` : romanDate(b);
  return `${romanDate(a)}–${tail}`;
}

export const TRAP_METHODS = ['FIT', 'ベイトトラップ'];
export const isTrap = r => TRAP_METHODS.includes(r.method);

// ラベルに載せる日付
export function labelDate(r) {
  if (isTrap(r) && r.trap_set_date) return romanRange(r.trap_set_date, r.trap_collect_date || '');
  return romanDate(r.date);
}

// 座標の十進表記 "35.6251N 139.2437E"
export function coordText(lat, lon) {
  if (lat == null || lon == null || lat === '' || lon === '') return '';
  const la = Number(lat), lo = Number(lon);
  return `${Math.abs(la).toFixed(4)}${la >= 0 ? 'N' : 'S'} ${Math.abs(lo).toFixed(4)}${lo >= 0 ? 'E' : 'W'}`;
}

// 学名の最初の単語＝属
export function genusOf(sci) {
  const w = String(sci || '').trim().split(/\s+/)[0] || '';
  return /^[A-Z][a-z-]+$/.test(w) ? w : '';
}

// 個体番号 AA-0001 … AA-9999 → AB-0001
export function specimenNo(n) {
  // n は 0 から始まる通し番号
  const block = Math.floor(n / 9999), num = (n % 9999) + 1;
  const a = String.fromCharCode(65 + Math.floor(block / 26) % 26);
  const b = String.fromCharCode(65 + block % 26);
  return `${a}${b}-${String(num).padStart(4, '0')}`;
}
export function parseSpecimenNo(s) {
  const m = /^([A-Z])([A-Z])-(\d{4})$/.exec(s || '');
  if (!m) return null;
  const block = (m[1].charCodeAt(0) - 65) * 26 + (m[2].charCodeAt(0) - 65);
  return block * 9999 + (+m[3] - 1);
}

// データラベルの行（地点名は折り返し前の1行）
export function dataLabelLines(r) {
  const coord = coordText(r.lat, r.lon);
  const elev = r.elevation_m !== '' && r.elevation_m != null ? `${Math.round(r.elevation_m)}m` : '';
  return [
    `${r.prefecture || ''}${r.city || ''}`,
    r.locality || '',
    [coord, elev].filter(Boolean).join(' '),
    labelDate(r),
    r.recorder || '',
  ];
}

// 同定ラベルの行。italic=true の行は学名
export function idLabelLines(r, no) {
  const L = [];
  if (r.name_ja) L.push({ t: r.name_ja });
  if (r.name_sci) L.push({ t: r.name_sci, italic: true });
  // 未同定で種名がないときは、分かっている分類（科・目）を載せる
  if (!r.name_ja && !r.name_sci) {
    const ja = r.subfamily_ja || r.family_ja || r.order_ja, sci = r.subfamily_sci || r.family_sci || r.order_sci;
    if (ja) L.push({ t: ja });
    if (sci) L.push({ t: sci });
    if (!ja && !sci && r.unidentified) L.push({ t: '未同定' });
  }
  if (r.sex && r.sex !== '不明') L.push({ t: r.sex });
  if (r.identifier || r.id_year) L.push({ t: `同定：${[r.identifier, r.id_year].filter(Boolean).join(' ')}` });
  if (no) L.push({ t: no });
  return L;
}

// 今日の日付（ローカル）"YYYY-MM-DD"
export function today(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
export function nowTime(d = new Date()) {
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}
// 灯火で0〜6時なら前日（夜をまたぐ採集は始めた日）
export function defaultRecordDate(method, d = new Date()) {
  if (method === '灯火' && d.getHours() < 6) {
    const p = new Date(d); p.setDate(p.getDate() - 1); return today(p);
  }
  return today(d);
}

// 2点間の距離（m）
export function distance(a, b) {
  const R = 6371000, toR = x => x * Math.PI / 180;
  const dLat = toR(b.lat - a.lat), dLon = toR(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toR(a.lat)) * Math.cos(toR(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

// 2点間の方位（度、北=0 時計回り）
export function bearing(a, b) {
  const toR = x => x * Math.PI / 180;
  const y = Math.sin(toR(b.lon - a.lon)) * Math.cos(toR(b.lat));
  const x = Math.cos(toR(a.lat)) * Math.sin(toR(b.lat)) - Math.sin(toR(a.lat)) * Math.cos(toR(b.lat)) * Math.cos(toR(b.lon - a.lon));
  return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
}
export const DIRS = ['北', '北北東', '北東', '東北東', '東', '東南東', '南東', '南南東', '南', '南南西', '南西', '西南西', '西', '西北西', '北西', '北北西'];
export const dirName = deg => DIRS[Math.round(deg / 22.5) % 16];
export const fmtDist = m => m < 1000 ? `${Math.round(m)}m` : `${(m / 1000).toFixed(m < 10000 ? 2 : 1)}km`;

// 文献の日付の表記から、年・月・日（月の範囲）を読み取る
// 例：1985.VII.3 / 1985.VII–VIII / 1985-07-03 / 1985/7/3 / 1985年7月3日 / 7〜8月 / VII
export function parseLooseDate(text) {
  const s = String(text || '').replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0)).trim();
  const o = { year: '', month: '', month_to: '', day: '' };
  if (!s) return o;
  const ym = s.match(/(1[6-9]\d\d|20\d\d)/);
  if (ym) o.year = Number(ym[1]);
  const rest = ym ? s.slice(s.indexOf(ym[1]) + 4) : s;
  const RANGE = '\\s*[-–—~〜～]\\s*';
  const rom = r => ROMAN.indexOf(r.toUpperCase()) + 1;
  let m;
  // ローマ数字の月
  if ((m = rest.match(new RegExp(`(?:^|[^A-Za-z])([IVX]{1,4})(?![A-Za-z])(?:\\.?(\\d{1,2}))?(?:${RANGE}([IVX]{1,4})(?![A-Za-z]))?`, 'i'))) && rom(m[1])) {
    o.month = rom(m[1]);
    if (m[2]) o.day = Number(m[2]);
    if (m[3] && rom(m[3])) o.month_to = rom(m[3]);
  } else if ((m = rest.match(new RegExp(`(\\d{1,2})\\s*月?(?:${RANGE}(\\d{1,2})\\s*月)`)))) {
    o.month = Number(m[1]); o.month_to = Number(m[2]);
  } else if ((m = rest.match(/(\d{1,2})\s*月\s*(?:(\d{1,2})\s*日)?/))) {
    o.month = Number(m[1]); if (m[2]) o.day = Number(m[2]);
  } else if (ym && (m = rest.match(/^\s*[-/.]\s*(\d{1,2})(?:\s*[-/.]\s*(\d{1,2}))?/))) {
    o.month = Number(m[1]); if (m[2]) o.day = Number(m[2]);
  }
  if (!(o.month >= 1 && o.month <= 12)) { o.month = ''; o.month_to = ''; o.day = ''; }
  if (o.month_to && !(o.month_to >= 1 && o.month_to <= 12)) o.month_to = '';
  if (o.month_to === o.month) o.month_to = '';
  if (o.day && !(o.day >= 1 && o.day <= 31)) o.day = '';
  return o;
}
// 文献記録の時期にあたる月（範囲は年をまたいでもよい）
export function litMonths(e) {
  const a = Number(e.month); if (!(a >= 1 && a <= 12)) return [];
  const b = Number(e.month_to); if (!(b >= 1 && b <= 12) || b === a) return [a];
  const out = []; for (let x = a; ; x = x % 12 + 1) { out.push(x); if (x === b) break; } return out;
}
// 時期の表示
export function litPeriod(e) {
  if (!e.month && !e.year) return '';
  const m = e.month ? `${ROMAN[e.month - 1]}${e.month_to ? '–' + ROMAN[e.month_to - 1] : ''}` : '';
  return [e.year, m, e.month_to ? '' : e.day].filter(Boolean).join('.');
}
