// 目・科・亜科の和名と学名のつながりを覚えておき、片方を入れたらもう片方を自動で入れる
// 一度入れた組み合わせは、記録を消しても覚えている（端末内の meta 'taxdict' に保存）
import * as db from './db.js';
import { S, live, ORDERS } from './ui.js';

const LEVELS = ['order', 'family', 'subfamily'];
const UP = { subfamily: 'family', family: 'order' };
const n = s => String(s || '').trim();
const key = s => n(s).toLowerCase();
let D = null; // { order: { ja: {和名: 学名}, sci: {学名(小文字): [学名, 和名]} }, ..., up: { family: {名前: [上の和名, 上の学名]}, subfamily: {...} } }

const empty = () => ({ order: { ja: {}, sci: {} }, family: { ja: {}, sci: {} }, subfamily: { ja: {}, sci: {} }, up: { family: {}, subfamily: {} } });

// ひとつの記録・種・文献記録から覚える
function learnOne(o) {
  let changed = false;
  for (const t of LEVELS) {
    const ja = n(o[t + '_ja']), sci = n(o[t + '_sci']);
    if (ja && sci) {
      if (D[t].ja[ja] !== sci) { D[t].ja[ja] = sci; changed = true; }
      const cur = D[t].sci[key(sci)];
      if (!cur || cur[1] !== ja || cur[0] !== sci) { D[t].sci[key(sci)] = [sci, ja]; changed = true; }
    }
    const u = UP[t];
    if (u && (ja || sci)) {
      const uj = n(o[u + '_ja']), us = n(o[u + '_sci']);
      if (uj || us) for (const k of [ja, key(sci)].filter(Boolean)) {
        const cur = D.up[t][k];
        if (!cur || cur[0] !== uj || cur[1] !== us) { D.up[t][k] = [uj, us]; changed = true; }
      }
    }
  }
  return changed;
}

export async function initTaxDict() {
  const m = await db.get('meta', 'taxdict');
  D = Object.assign(empty(), m ? m.value : {});
  for (const [ja, sci] of ORDERS) { if (!D.order.ja[ja]) D.order.ja[ja] = sci; if (!D.order.sci[key(sci)]) D.order.sci[key(sci)] = [sci, ja]; }
  let changed = !m;
  for (const o of [...live(), ...S.lit, ...S.species]) if (learnOne(o)) changed = true;
  if (changed) await save();
}
let timer = null;
const save = () => db.put('meta', { key: 'taxdict', value: D });
// 保存のたびに呼ぶ
export function learnTaxa(o) {
  if (!D || !o) return;
  if (learnOne(o)) { clearTimeout(timer); timer = setTimeout(save, 300); }
}

// 和名 → 学名、学名 → 和名
export function lookup(t, side, v) {
  if (!D || !n(v)) return '';
  if (side === 'ja') return D[t].ja[n(v)] || '';
  const e = D[t].sci[key(v)]; return e ? e[1] : '';
}
// 亜科 → 科、科 → 目
function upOf(t, ja, sci) {
  if (!D || !UP[t]) return null;
  return D.up[t][n(ja)] || D.up[t][key(sci)] || null;
}

// 入力画面の目・科・亜科の欄をつなぐ（p は id の頭：f / l / g）
export function linkTaxa(p, root = document) {
  const q = s => root.querySelector(s);
  let internal = false;
  const setVal = (el, v) => {
    if (!el || el.value === v) return;
    el.value = v; el.dataset.auto = '1';
    internal = true; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); internal = false;
  };
  const resolve = t => {
    const ja = q(`#${p}-${t}_ja`), sci = q(`#${p}-${t}_sci`);
    if (!ja || !sci) return;
    // 上の階級（亜科 → 科 → 目）が空なら、それも入れる
    const u = UP[t]; if (!u) return;
    const uj = q(`#${p}-${u}_ja`), us = q(`#${p}-${u}_sci`);
    if (!uj || !us || n(uj.value) || n(us.value)) return;
    const up = upOf(t, ja.value, sci.value);
    if (up) { if (up[0]) setVal(uj, up[0]); if (up[1]) setVal(us, up[1]); }
  };
  for (const t of LEVELS) {
    const ja = q(`#${p}-${t}_ja`), sci = q(`#${p}-${t}_sci`);
    if (!ja || !sci) continue;
    const pair = (from, to, side) => from.addEventListener('input', () => {
      if (internal) return;
      from.dataset.auto = '';
      const v = lookup(t, side, from.value);
      if (v && (!n(to.value) || to.dataset.auto === '1')) setVal(to, v);
      else if (!v && to.dataset.auto === '1') setVal(to, '');
      if (v) resolve(t);
    });
    pair(ja, sci, 'ja'); pair(sci, ja, 'sci');
    // 候補から選んだときなど（change だけ来るとき）
    for (const [from, to, side] of [[ja, sci, 'ja'], [sci, ja, 'sci']]) from.addEventListener('change', () => {
      if (internal) return;
      const v = lookup(t, side, from.value);
      if (v && !n(to.value)) setVal(to, v);
      if (v) resolve(t);
    });
  }
}
