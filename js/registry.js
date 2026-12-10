// 種の登録（採集する前から種の情報を入れておく）
// 登録した種は記録の数に入らない。初めて記録したとき、登録した情報が記録に入る（同期）
import * as db from './db.js';
import { $, $$, esc, S, live, stamp, clean, toast, ask, openSheet, ORDERS, speciesKey } from './ui.js';

export const TAXA = ['name_ja', 'name_sci', 'order_ja', 'order_sci', 'family_ja', 'family_sci', 'subfamily_ja', 'subfamily_sci'];
const norm = s => (s || '').trim().replace(/\s+/g, ' ').toLowerCase();

// 記録（または種）に当たる登録を探す。学名が同じか、和名が同じ（どちらかに学名がないとき）
export function findReg(r, exceptId) {
  const sci = norm(r.name_sci), ja = norm(r.name_ja);
  if (!sci && !ja) return null;
  return S.species.find(e => e.id !== exceptId && (
    (sci && norm(e.name_sci) === sci) ||
    (ja && norm(e.name_ja) === ja && (!sci || !norm(e.name_sci)))
  )) || null;
}
// 同じ種の記録
export const recsOf = e => live().filter(r => findReg(r) === e || (norm(e.name_sci) && norm(r.name_sci) === norm(e.name_sci)));

// 記録に登録の情報を入れる（空の欄だけ）。戻り値：入れた登録（なければ null）
export function applyReg(r) {
  const e = findReg(r);
  if (!e) return null;
  for (const k of TAXA) if (!r[k] && e[k]) r[k] = e[k];
  if (e.no_ja && !r.name_ja) r.no_ja = true;
  return e;
}

// 登録の作成・編集
export function openReg(entry = {}, { onSaved } = {}) {
  const isNew = !entry.id;
  const w = { id: entry.id || db.newId('S'), name_ja: '', no_ja: false, name_sci: '', order_ja: '', order_sci: '', family_ja: '', family_sci: '', subfamily_ja: '', subfamily_sci: '', memo: '', created_at: stamp(), ...entry };
  const pairs = (ja, sci) => {
    const m = new Map();
    for (const x of [...live(), ...S.species]) if (x[ja] || x[sci]) m.set(x[ja] + '|' + x[sci], [x[ja], x[sci]]);
    return [...m.values()];
  };
  const orders = [...ORDERS]; pairs('order_ja', 'order_sci').forEach(p => { if (!orders.some(o => o[0] === p[0])) orders.push(p); });
  const lists = { order: orders, family: pairs('family_ja', 'family_sci'), subfamily: pairs('subfamily_ja', 'subfamily_sci') };
  const dl = (id, list, i) => `<datalist id="${id}">${list.filter(p => p[i]).map(p => `<option value="${esc(p[i])}">`).join('')}</datalist>`;
  const { el, close } = openSheet(isNew ? '種を登録' : '登録した種', `
    <p class="note">まだ記録していない種も登録できます。登録しても記録の数には入りません。初めてこの種を記録すると、ここに入れた分類が記録に自動で入ります。</p>
    <div class="flags"><button type="button" class="chip" id="g-noja" aria-pressed="${!!w.no_ja}">和名なし</button></div>
    <label class="f" for="g-name_ja">和名</label><input type="text" id="g-name_ja" autocomplete="off">
    <label class="f" for="g-name_sci">学名</label><input type="text" id="g-name_sci" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="例：Rosalia batesi">
    <div class="grid2">
      ${['order', 'family', 'subfamily'].map(t => { const n = { order: '目', family: '科', subfamily: '亜科' }[t]; return `
      <div><label class="f" for="g-${t}_ja">${n}（和名）</label><input type="text" id="g-${t}_ja" list="g-dl-${t}-ja" autocomplete="off">${dl(`g-dl-${t}-ja`, lists[t], 0)}</div>
      <div><label class="f" for="g-${t}_sci">${n}（学名）</label><input type="text" id="g-${t}_sci" list="g-dl-${t}-sci" autocomplete="off" autocapitalize="off" spellcheck="false">${dl(`g-dl-${t}-sci`, lists[t], 1)}</div>`; }).join('')}
    </div>
    <label class="f" for="g-memo">メモ</label><textarea id="g-memo" placeholder="見分け方、出現時期、寄主植物、ねらう場所など"></textarea>
    <p class="note" id="g-n"></p>
    <h3>文献記録</h3>
    <div id="g-lit"></div>
    <button type="button" class="btn" id="g-litadd">${isNew ? '保存して、この種の文献記録を追加' : 'この種の文献記録を追加'}</button>
    <div class="sh-foot"><button type="button" class="btn pri" id="g-ok">保存</button>${isNew ? '' : '<button type="button" class="btn dng" id="g-del">登録を削除</button>'}</div>`, { save: '保存' });
  for (const k of [...TAXA, 'memo']) $('#g-' + k, el).value = w[k] || '';
  const nj = $('#g-name_ja', el);
  const refresh = () => {
    nj.disabled = !!w.no_ja; nj.placeholder = w.no_ja ? '和名なし' : '例：ルリボシカミキリ';
    const n = recsOf({ ...w, ...read() }).length;
    $('#g-n', el).textContent = n ? `この種の記録：${n}件` : 'この種の記録はまだありません（未記録）';
    const cur = { ...w, ...read() };
    const lit = S.lit.filter(e => (norm(cur.name_sci) && norm(e.name_sci) === norm(cur.name_sci)) || (norm(cur.name_ja) && norm(e.name_ja) === norm(cur.name_ja)));
    $('#g-lit', el).innerHTML = lit.length ? `<ul class="plain">${lit.map(e => `<li>${esc([(e.prefecture || '') + (e.city || ''), e.locality].filter(Boolean).join(' ') || '産地なし')}　<span class="muted">${esc(e.ref || '')}</span></li>`).join('')}</ul>` : '<p class="muted">この種の文献記録はまだありません</p>';
  };
  const read = () => { const o = {}; for (const k of [...TAXA, 'memo']) o[k] = $('#g-' + k, el).value.trim(); if (w.no_ja) o.name_ja = ''; return o; };
  // 目・科・亜科は、和名と学名の片方を入れるともう片方が入る
  for (const t of ['order', 'family', 'subfamily']) for (const i of [0, 1]) {
    const a = $(`#g-${t}_${i ? 'sci' : 'ja'}`, el), b = $(`#g-${t}_${i ? 'ja' : 'sci'}`, el);
    a.addEventListener('change', () => { const p = lists[t].find(x => x[i] === a.value.trim()); if (p && !b.value) b.value = p[1 - i] || ''; });
  }
  $('#g-noja', el).onclick = () => { w.no_ja = !w.no_ja; $('#g-noja', el).setAttribute('aria-pressed', w.no_ja); if (w.no_ja) nj.value = ''; refresh(); };
  nj.addEventListener('change', refresh); $('#g-name_sci', el).addEventListener('change', refresh);
  refresh();
  const save = async (after) => {
    Object.assign(w, read());
    if (!w.name_ja && !w.name_sci) return toast('和名か学名を入れてください');
    const dup = findReg(w, w.id);
    if (dup) return toast(`「${dup.name_ja || dup.name_sci}」はもう登録されています`);
    w.updated_at = stamp();
    await db.put('species', { ...w });
    const i = S.species.findIndex(x => x.id === w.id); if (i >= 0) S.species[i] = { ...w }; else S.species.push({ ...w });
    // すでに記録がある種なら、記録の分類もそろえるか聞く
    const recs = recsOf(w).filter(r => TAXA.some(k => w[k] && r[k] !== w[k]) || (w.no_ja && !r.no_ja));
    close();
    if (recs.length) {
      const v = await ask('記録の分類もそろえますか？', `<p>この種の記録${recs.length}件の和名・学名・目・科・亜科を、登録した内容にそろえます。空欄の項目はそのままです。</p>`,
        [{ label: 'そろえない', value: false }, { label: 'そろえる', value: true, cls: 'pri' }]);
      if (v) {
        for (const r of recs) { for (const k of TAXA) if (w[k]) r[k] = w[k]; if (w.no_ja) r.no_ja = true; r.updated_at = stamp(); await db.put('records', clean(r)); }
        S.fn.renderMarkers(); toast(`${recs.length}件の記録をそろえました`);
      }
    } else toast(isNew ? '種を登録しました' : '保存しました');
    S.fn.renderList();
    onSaved && onSaved(w);
    if (typeof after === 'function') after(w);
  };
  $('#sh-save').onclick = () => save(); $('#g-ok', el).onclick = () => save();
  // 登録を保存してから、種の情報が入った文献記録の画面を開く
  $('#g-litadd', el).onclick = () => save(e => S.fn.openLit(null, Object.fromEntries([...TAXA, 'no_ja'].map(k => [k, e[k] || (k === 'no_ja' ? false : '')]))));
  if (!isNew) $('#g-del', el).onclick = async () => {
    const v = await ask('登録を削除しますか？', '<p>記録は消えません。</p>', [{ label: 'やめる', value: false }, { label: '削除', value: true, cls: 'dng' }]);
    if (!v) return;
    await db.del('species', w.id); S.species = S.species.filter(x => x.id !== w.id); close(); S.fn.renderList();
  };
}

export { speciesKey };
