// 座標の入力：十進（35.6251）でも60進（35°37′30″N、35 37 30、北緯35度37分30秒）でも入れられる
// 本当の値（十進）は隠し欄 #p-lat / #p-lon に入り、これまでの処理はそのまま動く

const LAT_NEG = /[Ss]|南緯/, LON_NEG = /[Ww]|西経/;

// 1つの座標を読む。axis: 'lat' | 'lon'。読めなければ null
export function parseCoord(text, axis) {
  let s = String(text ?? '').normalize('NFKC').trim();
  if (!s) return null;
  let sign = 1;
  if ((axis === 'lat' ? LAT_NEG : LON_NEG).test(s)) sign = -1;
  if (axis === 'lat' && /[EWew]|東経|西経/.test(s)) return null;
  if (axis === 'lon' && /[NSns]|北緯|南緯/.test(s)) return null;
  s = s.replace(/北緯|南緯|東経|西経|[NSEWnsew]/g, ' ');
  if (/^\s*-/.test(s)) { sign = -sign; s = s.replace('-', ' '); }
  if (/-/.test(s)) return null;
  // 度・分・秒の記号や区切りは空白にする（35°37'30" / 35度37分30秒 / 35:37:30 / 35 37 30）
  s = s.replace(/,(?=\d)/g, '.'); // 35,6251 → 35.6251
  const nums = s.split(/[^0-9.]+/).filter(Boolean);
  if (!nums.length || nums.length > 3 || nums.some(n => !/^\d+(\.\d+)?$/.test(n))) return null;
  const [d, m = 0, sec = 0] = nums.map(Number);
  if (nums.length > 1 && (!Number.isInteger(d) || m >= 60 || sec >= 60)) return null;
  if (nums.length === 3 && !Number.isInteger(m)) return null;
  const v = sign * (d + m / 60 + sec / 3600);
  if (Math.abs(v) > (axis === 'lat' ? 90 : 180)) return null;
  return Math.round(v * 1e6) / 1e6;
}

// 「35.6251, 139.2437」「35°37′30″N 139°14′37″E」のように、緯度と経度をまとめて貼り付けたとき
export function parsePair(text) {
  const s = String(text ?? '').normalize('NFKC').trim();
  let a, b, m;
  if (/[;，、]/.test(s) || /\d\s*,\s+\D?\d/.test(s) || /,\s*[-\d]/.test(s) && s.split(',').length === 2) [a, b] = s.split(/\s*[,;，、]\s*/);
  else if ((m = s.match(/^(.*\d[^NSns北南]*(?:[NSns]|北緯|南緯))\s*(.*\d.*)$/))) [a, b] = [m[1], m[2]];
  else if ((m = s.match(/^(.*?\d.*?)\s*((?:[EWew]|東経|西経)\s*\d.*)$/))) [a, b] = [m[1], m[2]];
  else if ((m = s.match(/^(-?\d+\.\d+)\s+(-?\d+\.\d+)$/))) [a, b] = [m[1], m[2]];
  else return null;
  const la = parseCoord(a, 'lat'), lo = parseCoord(b, 'lon');
  return la != null && lo != null ? { lat: la, lon: lo } : null;
}

// 十進 → 度分秒の表示
export function toDMS(v, axis) {
  const h = axis === 'lat' ? (v < 0 ? 'S' : 'N') : (v < 0 ? 'W' : 'E');
  let a = Math.abs(v), d = Math.floor(a), m = Math.floor((a - d) * 60), s = Math.round(((a - d) * 60 - m) * 600) / 10;
  if (s >= 60) { s = 0; m++; } if (m >= 60) { m = 0; d++; }
  return `${d}°${String(m).padStart(2, '0')}′${s.toFixed(1).padStart(4, '0')}″${h}`;
}
const isDecimalText = t => /^\s*-?\d+(\.\d+)?\s*$/.test(String(t || '').normalize('NFKC'));

// 読み取れない座標が入っていれば、知らせる文を返す（保存の前に使う）
export const coordError = (root = document) => root.querySelector('.coord2 .note.bad') ? '緯度・経度を読み取れません。例：35.6251 / 35°37′30″N / 35 37 30' : '';

export const coordInputs = p => `<div class="grid2 coord2">
  <div><label class="f" for="${p}-lat-in">緯度</label><input type="text" id="${p}-lat-in" autocomplete="off" spellcheck="false" inputmode="text" placeholder="35.6251 / 35°37′30″N"><div class="note" id="${p}-lat-note"></div></div>
  <div><label class="f" for="${p}-lon-in">経度</label><input type="text" id="${p}-lon-in" autocomplete="off" spellcheck="false" inputmode="text" placeholder="139.2437 / 139°14′37″E"><div class="note" id="${p}-lon-note"></div></div>
</div><input type="hidden" id="${p}-lat"><input type="hidden" id="${p}-lon">`;

export function bindCoord(p, root = document) {
  const q = s => root.querySelector(s);
  const desc = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
  const ax = {};
  for (const axis of ['lat', 'lon']) {
    const h = q(`#${p}-${axis}`), vis = q(`#${p}-${axis}-in`), note = q(`#${p}-${axis}-note`);
    if (!h || !vis) return;
    ax[axis] = { h, vis, note };
    const showNote = () => {
      const t = vis.value.trim(), v = parseCoord(t, axis);
      note.classList.toggle('bad', !!t && v == null);
      note.textContent = !t ? '' : v == null ? '読み取れません（例：35.6251 / 35°37′30″N / 35 37 30）' : isDecimalText(t) ? `60進：${toDMS(v, axis)}` : `十進：${v.toFixed(6)}`;
    };
    // プログラムから値を入れたとき（GPS・地図で選んだときなど）は、見える欄に十進で出す
    Object.defineProperty(h, 'value', { configurable: true, get() { return desc.get.call(h); }, set(v) {
      desc.set.call(h, v ?? '');
      const cur = parseCoord(vis.value, axis), nv = v === '' || v == null ? null : Number(v);
      if (cur !== nv) vis.value = nv == null || !Number.isFinite(nv) ? '' : String(nv);
      showNote();
    } });
    ax[axis].showNote = showNote;
  }
  const put = (axis, v) => { desc.set.call(ax[axis].h, v == null ? '' : String(v)); ax[axis].h.dispatchEvent(new Event('input', { bubbles: true })); ax[axis].h.dispatchEvent(new Event('change', { bubbles: true })); };
  for (const axis of ['lat', 'lon']) {
    const { vis, showNote } = ax[axis];
    vis.addEventListener('input', () => {
      const t = vis.value;
      let v = parseCoord(t, axis);
      if (v == null && t.trim()) {
        // 緯度と経度をまとめて入れた・貼り付けたときは2つに分ける
        const pr = parsePair(t);
        if (pr) { ax.lat.vis.value = String(pr.lat); ax.lon.vis.value = String(pr.lon); put('lat', pr.lat); put('lon', pr.lon); ax.lat.showNote(); ax.lon.showNote(); return; }
      }
      showNote();
      if (v != null || !t.trim()) put(axis, v);
    });
  }
  ax.lat.showNote(); ax.lon.showNote();
}
