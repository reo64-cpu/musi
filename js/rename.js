// 学名の一括置換（分類の見直しで学名が変わったとき）
import * as db from './db.js';
import { $, esc, S, live, stamp, clean, toast, ask, openSheet } from './ui.js';

const FIELDS = ['name_sci', 'name_ja', 'order_ja', 'order_sci', 'family_ja', 'family_sci', 'subfamily_ja', 'subfamily_sci'];
const norm = s => (s || '').trim().replace(/\s+/g, ' ').toLowerCase();

export function bulkRenameCard() {
  return `<div class="card"><h2>学名の一括置換</h2><p>分類の見直しで学名が変わったときに、その学名の記録をまとめて書き換えます。和名・目・科・亜科も一緒に書き換えられます。</p>
    <button type="button" class="btn" id="s-rename">学名を一括で書き換える</button></div>`;
}

export function openRename(oldSci = '') {
  const targets = q => live().filter(r => q && norm(r.name_sci) === norm(q));
  const sciList = [...new Set(live().map(r => r.name_sci).filter(Boolean))].sort();
  const { el, close } = openSheet('学名の一括置換', `
    <label class="f" for="rn-old">今の学名</label>
    <input type="text" id="rn-old" list="rn-dl" value="${esc(oldSci)}" autocomplete="off" autocapitalize="off" spellcheck="false">
    <datalist id="rn-dl">${sciList.map(s => `<option value="${esc(s)}">`).join('')}</datalist>
    <p class="note" id="rn-n"></p>
    <h3>書き換えた後</h3>
    <p class="note">空欄にした項目は、空欄に書き換わります。変えない項目は今の値のままにしてください。</p>
    <label class="f" for="rn-name_sci">学名</label><input type="text" id="rn-name_sci" autocomplete="off" autocapitalize="off" spellcheck="false">
    <label class="f" for="rn-name_ja">和名</label><input type="text" id="rn-name_ja" autocomplete="off">
    <div class="grid2">
      <div><label class="f" for="rn-order_ja">目（和名）</label><input type="text" id="rn-order_ja"></div>
      <div><label class="f" for="rn-order_sci">目（学名）</label><input type="text" id="rn-order_sci" autocapitalize="off"></div>
      <div><label class="f" for="rn-family_ja">科（和名）</label><input type="text" id="rn-family_ja"></div>
      <div><label class="f" for="rn-family_sci">科（学名）</label><input type="text" id="rn-family_sci" autocapitalize="off"></div>
      <div><label class="f" for="rn-subfamily_ja">亜科（和名）</label><input type="text" id="rn-subfamily_ja"></div>
      <div><label class="f" for="rn-subfamily_sci">亜科（学名）</label><input type="text" id="rn-subfamily_sci" autocapitalize="off"></div>
    </div>
    <div class="sh-foot"><button type="button" class="btn pri" id="rn-go">書き換える</button></div>`);
  const load = () => {
    const t = targets($('#rn-old', el).value);
    $('#rn-n', el).textContent = $('#rn-old', el).value ? `当てはまる記録：${t.length}件` : '書き換える前の学名を選んでください';
    const latest = t.reduce((a, b) => (!a || (b.updated_at || '') > (a.updated_at || '') ? b : a), null);
    for (const k of FIELDS) $('#rn-' + k, el).value = latest ? (latest[k] || '') : '';
  };
  $('#rn-old', el).addEventListener('change', load);
  $('#rn-old', el).addEventListener('input', () => { const t = targets($('#rn-old', el).value); $('#rn-n', el).textContent = `当てはまる記録：${t.length}件`; });
  load();
  $('#rn-go', el).onclick = async () => {
    const t = targets($('#rn-old', el).value);
    if (!t.length) return toast('当てはまる記録がありません');
    const nv = {}; for (const k of FIELDS) nv[k] = $('#rn-' + k, el).value.trim();
    if (!nv.name_sci) return toast('新しい学名を入れてください');
    const ok = await ask('書き換えますか？', `<p>${t.length}件の記録の学名を<br><i>${esc($('#rn-old', el).value)}</i> → <i>${esc(nv.name_sci)}</i><br>に書き換えます。直後なら元に戻せます。</p>`,
      [{ label: 'やめる', value: false }, { label: '書き換える', value: true, cls: 'pri' }]);
    if (!ok) return;
    const before = t.map(r => [r, Object.fromEntries(FIELDS.map(k => [k, r[k]])), r.updated_at]);
    for (const r of t) { Object.assign(r, nv); r.updated_at = stamp(); await db.put('records', clean(r)); }
    // 登録した種も書き換える
    const regs = S.species.filter(e => norm(e.name_sci) === norm($('#rn-old', el).value));
    const regBefore = regs.map(e => [e, Object.fromEntries(FIELDS.map(k => [k, e[k]]))]);
    for (const e of regs) { Object.assign(e, nv); e.updated_at = stamp(); await db.put('species', { ...e }); }
    close(); S.fn.renderMarkers(); S.fn.renderList();
    toast(`${t.length}件を書き換えました`, { label: '元に戻す', fn: async () => {
      for (const [r, v, u] of before) { Object.assign(r, v); r.updated_at = stamp(); await db.put('records', clean(r)); }
      for (const [e, v] of regBefore) { Object.assign(e, v); e.updated_at = stamp(); await db.put('species', { ...e }); }
      S.fn.renderMarkers(); S.fn.renderList(); toast('元に戻しました');
    } }, 10000);
  };
}
