// 記録の一覧と検索（目・科・亜科・属・期間・採集方法・記録者など）
import { romanDate, genusOf } from './format.js';
import { $, $$, esc, S, live, recordRow, fillThumbs, freeUrls } from './ui.js';

const Q = { text: '', order: '', family: '', subfamily: '', genus: '', from: '', to: '', method: '', recorder: '', type: '', unid: false, unprinted: false };
let built = false;

const has = (vals, q) => { const ql = q.toLowerCase(); return vals.some(v => (v || '').toLowerCase().includes(ql)); };

export function matches(r) {
  if (Q.text && !has([r.name_ja, r.name_sci, r.locality, r.prefecture, r.city, r.notes, r.order_ja, r.order_sci, r.family_ja, r.family_sci, r.subfamily_ja, r.subfamily_sci, r.no_ja ? '和名なし' : '', r.unidentified ? '未同定' : '', ...(r.specimen_nos || [])], Q.text)) return false;
  if (Q.order && !has([r.order_ja, r.order_sci], Q.order)) return false;
  if (Q.family && !has([r.family_ja, r.family_sci], Q.family)) return false;
  if (Q.subfamily && !has([r.subfamily_ja, r.subfamily_sci], Q.subfamily)) return false;
  if (Q.genus && !has([genusOf(r.name_sci)], Q.genus)) return false;
  if (Q.from && (r.date || '') < Q.from) return false;
  if (Q.to && (r.date || '') > Q.to) return false;
  if (Q.method && r.method !== Q.method && !(Q.method === 'その他' && r.method === 'その他')) return false;
  if (Q.recorder && r.recorder !== Q.recorder) return false;
  if (Q.type && r.record_type !== Q.type) return false;
  if (Q.unid && !r.unidentified) return false;
  if (Q.unprinted && !(r.record_type === '採集' && !(r.label_printed_data && r.label_printed_id))) return false;
  return true;
}

function label() {
  const parts = [];
  if (Q.order) parts.push(Q.order); if (Q.family) parts.push(Q.family); if (Q.subfamily) parts.push(Q.subfamily); if (Q.genus) parts.push(Q.genus);
  if (Q.text) parts.push(`「${Q.text}」`);
  if (Q.from || Q.to) parts.push(`${Q.from ? romanDate(Q.from) : ''}〜${Q.to ? romanDate(Q.to) : ''}`);
  if (Q.method) parts.push(Q.method); if (Q.recorder) parts.push(Q.recorder); if (Q.type) parts.push(Q.type);
  if (Q.unid) parts.push('未同定'); if (Q.unprinted) parts.push('未印刷');
  return parts.length ? '検索結果：' + parts.join('・') : 'すべての記録';
}

function build() {
  const box = $('#search');
  const opts = (pairs) => [...new Set(pairs.flat().filter(Boolean))].sort().map(v => `<option value="${esc(v)}">`).join('');
  const rs = live();
  box.innerHTML = `
    <div class="grid2 qtop"><div><label class="f" for="q-text">キーワード</label><input type="search" id="q-text" placeholder="和名・学名・地点名・個体番号" aria-label="検索"></div>
      <div><label class="f" for="q-genus">属名</label><input type="search" id="q-genus" list="dl-genus" autocomplete="off" autocapitalize="words" spellcheck="false" placeholder="例：Rosalia"></div></div>
    <div class="row" style="margin-top:8px">
      <button type="button" class="chip" id="q-unid" aria-pressed="false">同定待ち</button>
      <button type="button" class="chip" id="q-unp" aria-pressed="false">まだ印刷していない</button>
    </div>
    <details id="q-more"><summary>くわしい条件 <span class="muted" id="q-n"></span></summary>
      <div class="grid2">
        <div><label class="f" for="q-order">目</label><input type="text" id="q-order" list="dl-order" placeholder="コウチュウ目 / Coleoptera" autocomplete="off"></div>
        <div><label class="f" for="q-family">科</label><input type="text" id="q-family" list="dl-family" placeholder="和名でも学名でも" autocomplete="off"></div>
        <div><label class="f" for="q-subfamily">亜科</label><input type="text" id="q-subfamily" list="dl-sub" autocomplete="off"></div>
        <div><label class="f" for="q-from">この日から</label><input type="date" id="q-from"></div>
        <div><label class="f" for="q-to">この日まで</label><input type="date" id="q-to"></div>
        <div><label class="f" for="q-method">採集方法</label><select id="q-method"><option value="">すべて</option>${[...S.settings.methods, 'その他'].map(m => `<option>${esc(m)}</option>`).join('')}</select></div>
        <div><label class="f" for="q-recorder">採集者・観察者</label><select id="q-recorder"><option value="">すべて</option>${[...new Set([...S.settings.recorders, ...rs.map(r => r.recorder)].filter(Boolean))].map(m => `<option>${esc(m)}</option>`).join('')}</select></div>
        <div><label class="f" for="q-type">種類</label><select id="q-type"><option value="">採集と観察</option><option>採集</option><option>観察</option></select></div>
      </div>
      <div class="row" style="margin:12px 0"><button type="button" class="btn sm" id="q-clear">条件をすべて消す</button></div>
    </details>
    <datalist id="dl-order">${opts(rs.map(r => [r.order_ja, r.order_sci]))}</datalist>
    <datalist id="dl-family">${opts(rs.map(r => [r.family_ja, r.family_sci]))}</datalist>
    <datalist id="dl-sub">${opts(rs.map(r => [r.subfamily_ja, r.subfamily_sci]))}</datalist>
    <datalist id="dl-genus">${opts(rs.map(r => [genusOf(r.name_sci)]))}</datalist>
    <div class="row" style="justify-content:space-between;margin-top:10px"><b id="q-sum"></b><button type="button" class="btn sm pri" id="q-map">地図で見る</button></div>`;
  const bind = (id, k, ev = 'input') => $('#' + id).addEventListener(ev, e => { Q[k] = e.target.value.trim(); results(); });
  bind('q-text', 'text'); bind('q-order', 'order'); bind('q-family', 'family'); bind('q-subfamily', 'subfamily'); bind('q-genus', 'genus');
  bind('q-from', 'from', 'change'); bind('q-to', 'to', 'change'); bind('q-method', 'method', 'change'); bind('q-recorder', 'recorder', 'change'); bind('q-type', 'type', 'change');
  $('#q-unid').onclick = e => { Q.unid = !Q.unid; e.target.setAttribute('aria-pressed', Q.unid); results(); };
  $('#q-unp').onclick = e => { Q.unprinted = !Q.unprinted; e.target.setAttribute('aria-pressed', Q.unprinted); results(); };
  $('#q-clear').onclick = () => { Object.keys(Q).forEach(k => { Q[k] = typeof Q[k] === 'boolean' ? false : ''; }); built = false; renderSearch(); };
  $('#q-map').onclick = () => { const list = live().filter(matches); S.fn.focusRecords(list, label()); };
  // 値を戻す
  for (const [id, k] of [['q-text', 'text'], ['q-order', 'order'], ['q-family', 'family'], ['q-subfamily', 'subfamily'], ['q-genus', 'genus'], ['q-from', 'from'], ['q-to', 'to'], ['q-method', 'method'], ['q-recorder', 'recorder'], ['q-type', 'type']]) $('#' + id).value = Q[k];
  $('#q-unid').setAttribute('aria-pressed', Q.unid); $('#q-unp').setAttribute('aria-pressed', Q.unprinted);
  built = true;
}

async function results() {
  freeUrls();
  const list = live().filter(matches).sort((a, b) => ((b.date || '') + (b.time || '')).localeCompare((a.date || '') + (a.time || '')));
  const n = ['order', 'family', 'subfamily', 'from', 'to', 'method', 'recorder', 'type'].filter(k => Q[k]).length;
  $('#q-n').textContent = n ? `（${n}つ指定中）` : '';
  $('#q-sum').textContent = `${list.length}件`;
  $('#listCount').textContent = `全${live().length}件`;
  $('#q-map').disabled = !list.length;
  const ul = $('#list');
  if (!list.length) { ul.innerHTML = `<li class="empty" style="display:block">${live().length ? '当てはまる記録がありません' : 'まだ記録がありません。地図の「ここに記録」から始めましょう'}</li>`; return; }
  ul.innerHTML = list.slice(0, 300).map(r => recordRow({ ...r, _dateText: romanDate(r.date) })).join('') + (list.length > 300 ? `<li class="empty" style="display:block">ほか${list.length - 300}件。条件で絞り込んでください</li>` : '');
  $$('li[data-id]', ul).forEach(li => li.onclick = () => S.fn.openRecord(S.records.find(r => r.id === li.dataset.id), false));
  await fillThumbs(ul);
}

let stampN = -1;
export function renderSearch() {
  const n = S.records.length + '|' + S.records.reduce((m, r) => (r.updated_at || '') > m ? r.updated_at : m, '');
  if (!built || n !== stampN) { build(); stampN = n; }
  results();
}
export function invalidateSearch() { built = false; }
