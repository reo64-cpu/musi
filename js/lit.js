// 文献記録（論文・報告などに載っている記録）。自分の記録とは別に保存する
import { coordInputs, bindCoord, coordError } from './coord.js';
import { linkTaxa } from './taxdict.js';
import { sciInputs, bindSci, splitSci } from './sciname.js';
import * as db from './db.js';
import { coordText, parseLooseDate, litPeriod, ROMAN } from './format.js';
import { reverseGeocode } from './geo.js';
import { $, $$, esc, S, live, stamp, toast, ask, openSheet, ORDERS, familyColor } from './ui.js';
import { findReg, TAXA } from './registry.js';

const norm = s => (s || '').trim().replace(/\s+/g, ' ').toLowerCase();
export const litTitle = e => e.name_ja || e.name_sci || '種名なし';
const sameSp = (a, b) => (norm(a.name_sci) && norm(a.name_sci) === norm(b.name_sci)) || (!norm(a.name_sci) || !norm(b.name_sci)) && norm(a.name_ja) && norm(a.name_ja) === norm(b.name_ja);
export const litOfSpecies = s => S.lit.filter(e => sameSp(e, s));
export const recsOfSpecies = s => live().filter(r => sameSp(r, s));
// 文献の表記を組み立てる（一覧や絞り込みに使う）
export function composeRef(e) {
  const au = (e.authors || []).filter(Boolean).join('・');
  const head = [au, e.ref_year ? `(${e.ref_year})` : ''].filter(Boolean).join(' ');
  const body = [e.ref_title, e.ref_source].filter(Boolean).join('. ');
  return [head, body].filter(Boolean).join(' ') || '';
}
// 掲載誌：巻号・ページの前までを誌名とする（例：「月刊むし 230: 12–15」→「月刊むし」）
export const journalOf = src => { const t = String(src || '').trim(); const m = t.match(/^(.*?)[\s,，、]*(?:\(|（|第?\s*\d|vol\.?\s*\d|no\.?\s*\d)/i); return (m && m[1].trim()) || t; };
// 「月刊むし 230: 12–15」→ 掲載誌「月刊むし」・号数「230」・ページ「12–15」
export function splitSource(src) {
  const t = String(src || '').trim();
  if (!t) return { journal: '', issue: '', pages: '' };
  const journal = journalOf(t);
  const rest = t.slice(journal.length).replace(/^[\s,，、.]+/, '');
  let issue = rest, pages = '';
  const m = rest.match(/^(.*?)\s*[:：]\s*(.*)$/);
  if (m) { issue = m[1]; pages = m[2]; }
  else { const k = rest.lastIndexOf(','); if (k > 0) { issue = rest.slice(0, k); pages = rest.slice(k + 1); } }
  return { journal, issue: issue.trim(), pages: pages.replace(/^p{1,2}\.\s*/, '').trim() };
}
export function composeSource(e) {
  const j = (e.ref_journal || '').trim(), i = (e.ref_issue || '').trim(), p = (e.ref_pages || '').trim();
  return [j, i].filter(Boolean).join(' ') + (p ? ((j || i) ? ': ' : '') + p : '');
}
// 古い形式（文献を1行で入れていたもの）を読み替える
export function upgradeLit(e) {
  if (!Array.isArray(e.authors)) e.authors = typeof e.authors === 'string' && e.authors ? e.authors.split(/\s*;\s*/).filter(Boolean) : [];
  if (!e.ref_title && !e.authors.length && e.ref) e.ref_title = e.ref;
  if (e.ref_title == null) e.ref_title = ''; if (e.ref_year == null) e.ref_year = ''; if (e.ref_source == null) e.ref_source = '';
  if (e.ref_journal == null && e.ref_issue == null && e.ref_pages == null) { const s = splitSource(e.ref_source); e.ref_journal = s.journal; e.ref_issue = s.issue; e.ref_pages = s.pages; }
  for (const k of ['ref_journal', 'ref_issue', 'ref_pages']) if (e[k] == null) e[k] = String(e[k] ?? '');
  return e;
}
export const litWhen = e => e.date_text || litPeriod(e);
const refShort = e => (e.ref || '').length > 60 ? e.ref.slice(0, 60) + '…' : (e.ref || '');

// ---------- 地図のピン（四角に「文」） ----------
export function litIcon(e, dx = 0) {
  const color = S.settings.pinColor === 'family' ? familyColor(e) : 'var(--lit)';
  return L.divIcon({ className: '', html: `<div class="lpin ${e.lat_src === 'guess' ? 'guess' : ''}" style="background:${color}">文</div>`, iconSize: [22, 22], iconAnchor: [11 - dx, 11], popupAnchor: [dx, -12] });
}
export function litPopup(e) {
  const mine = recsOfSpecies(e).length;
  return `<div><span class="badge lit">文献記録</span> <b>${esc(litTitle(e))}</b>${e.name_sci ? ` <i>${esc(e.name_sci)}</i>` : ''}
    <div>${esc([(e.prefecture || '') + (e.city || ''), e.locality].filter(Boolean).join(' '))}${litWhen(e) ? `　${esc(litWhen(e))}` : ''}</div>
    <div class="muted" style="font-size:13px">${esc(refShort(e))}</div>
    <div class="muted" style="font-size:13px">${mine ? `自分の記録：この種 ${mine}件あり` : '自分の記録：この種はまだなし'}${e.lat_src === 'guess' ? '・位置は地名から推定' : ''}</div>
    <div class="row" style="gap:6px;margin-top:4px"><button type="button" class="btn sm" data-lopen>開く</button><button type="button" class="btn sm" data-lnav>案内</button></div></div>`;
}
export function bindLitPopup(el, e) {
  $('[data-lopen]', el).onclick = () => openLit(S.lit.find(x => x.id === e.id));
  $('[data-lnav]', el).onclick = () => S.fn.startNav({ lat: e.lat, lon: e.lon, name: '文献：' + litTitle(e) });
}

// ---------- 一覧のページ ----------
const LQ = { text: '', ref: '', genus: '' };
export function renderLit() {
  const box = $('#lit');
  if (!$('#l-q', box)) {
    box.innerHTML = `<div class="row" style="margin-bottom:8px"><button type="button" class="btn pri" id="l-add">文献記録を追加</button><button type="button" class="btn" id="l-map">地図で見る</button></div>
      <input type="search" id="l-q" placeholder="種名・科名・産地・文献などで検索" aria-label="文献記録の検索">
      <div class="grid2"><div><label class="f" for="l-gq">属名で絞り込み</label><input type="search" id="l-gq" list="l-dl-gq" autocomplete="off" autocapitalize="words" spellcheck="false" placeholder="例：Rosalia"><datalist id="l-dl-gq"></datalist></div>
      <div><label class="f" for="l-rf">文献で絞り込み</label><select id="l-rf"></select></div></div>
      <p style="margin:10px 0 0"><b id="l-sum"></b></p><ul class="rlist" id="l-list" style="padding:0"></ul>`;
    $('#l-q').addEventListener('input', e => { LQ.text = e.target.value.trim().toLowerCase(); renderLit(); });
    $('#l-rf').onchange = e => { LQ.ref = e.target.value; renderLit(); };
    $('#l-gq').addEventListener('input', e => { LQ.genus = e.target.value.trim().toLowerCase(); renderLit(); });
    $('#l-add').onclick = () => openLit(null);
    $('#l-map').onclick = () => { const l = filtered().filter(e => e.lat != null); if (!l.length) return toast('位置のある文献記録がありません'); S.fn.focusRecords(l, '文献記録'); };
  }
  $('#l-dl-gq').innerHTML = [...new Set(S.lit.map(e => splitSci(e.name_sci).genus).filter(Boolean))].sort().map(g => `<option value="${esc(g)}">`).join('');
  const refs = [...new Set(S.lit.map(e => e.ref).filter(Boolean))].sort();
  if (LQ.ref && !refs.includes(LQ.ref)) LQ.ref = '';
  $('#l-rf').innerHTML = `<option value="">すべての文献（${refs.length}件）</option>` + refs.map(r => `<option value="${esc(r)}" ${r === LQ.ref ? 'selected' : ''}>${esc(r.length > 50 ? r.slice(0, 50) + '…' : r)}</option>`).join('');
  const list = filtered().sort((a, b) => (a.order_sci || a.order_ja || '~').localeCompare(b.order_sci || b.order_ja || '~') || (a.family_sci || a.family_ja || '~').localeCompare(b.family_sci || b.family_ja || '~') || litTitle(a).localeCompare(litTitle(b)));
  $('#listCount').textContent = `文献記録 全${S.lit.length}件`;
  $('#l-sum').textContent = `${list.length}件`;
  const ul = $('#l-list');
  ul.innerHTML = list.length ? list.slice(0, 500).map(e => `<li data-lid="${esc(e.id)}" class="litrow"><span class="lmark">文</span><div>
      <div class="nm">${esc(litTitle(e))}${e.no_ja ? ' <span class="badge wait2">和名なし</span>' : ''}</div>${e.name_sci ? `<div class="sci">${esc(e.name_sci)}</div>` : ''}
      <div class="meta">${esc([(e.prefecture || '') + (e.city || ''), e.locality].filter(Boolean).join(' '))}${litWhen(e) ? `　${esc(litWhen(e))}` : ''}${e.month ? '' : '　<span class="badge wait2">時期なし</span>'}</div>
      <div class="meta">${esc(refShort(e))}</div></div>
      <div>${e.lat == null ? '<span class="badge wait">位置なし</span>' : ''}${recsOfSpecies(e).length ? '<br><span class="badge col">自分の記録あり</span>' : ''}</div></li>`).join('')
    : `<li class="empty" style="display:block">${S.lit.length ? '当てはまる文献記録がありません' : 'まだ文献記録がありません。「文献記録を追加」から、論文や報告に載っている記録を入れられます'}</li>`;
  $$('li[data-lid]', ul).forEach(li => li.onclick = () => openLit(S.lit.find(e => e.id === li.dataset.lid)));
}
function filtered() {
  return S.lit.filter(e => (!LQ.ref || e.ref === LQ.ref) && (!LQ.genus || splitSci(e.name_sci).genus.toLowerCase() === LQ.genus) && (!LQ.text || [e.name_ja, e.name_sci, e.order_ja, e.order_sci, e.family_ja, e.family_sci, e.subfamily_ja, e.subfamily_sci, e.prefecture, e.city, e.locality, e.ref, ...(e.authors || []), e.ref_title, e.memo, e.collector, e.date_text].some(v => (v || '').toLowerCase().includes(LQ.text))));
}

// ---------- 追加・編集 ----------
export function openLit(entry, keep = {}) {
  const isNew = !entry;
  // 開いた画面（地図で位置を選んだあとも、保存したらここへ戻る）
  const back = keep._from || S.view; delete keep._from;
  const goBack = () => { if (S.view !== back) S.fn.show(back); };
  const w = { id: db.newId('L'), authors: [], ref_title: '', ref_year: '', ref_source: '', ref_journal: '', ref_issue: '', ref_pages: '', name_ja: '', no_ja: false, name_sci: '', order_ja: '', order_sci: '', family_ja: '', family_sci: '', subfamily_ja: '', subfamily_sci: '',
    prefecture: '', city: '', locality: '', lat: null, lon: null, lat_src: 'ref', date_text: '', year: '', month: '', month_to: '', day: '', count: '', collector: '', ref: '', memo: '', created_at: stamp(), ...keep, ...(entry || {}) };
  upgradeLit(w); w.authors = [...w.authors];
  const pairs = (ja, sci) => { const m = new Map(); for (const x of [...live(), ...S.species, ...S.lit]) if (x[ja] || x[sci]) m.set(x[ja] + '|' + x[sci], [x[ja], x[sci]]); return [...m.values()]; };
  const orders = [...ORDERS]; pairs('order_ja', 'order_sci').forEach(p => { if (!orders.some(o => o[0] === p[0])) orders.push(p); });
  const lists = { order: orders, family: pairs('family_ja', 'family_sci'), subfamily: pairs('subfamily_ja', 'subfamily_sci'), name: pairs('name_ja', 'name_sci') };
  const dl = (id, list, i) => `<datalist id="${id}">${[...new Set(list.map(p => p[i]).filter(Boolean))].map(v => `<option value="${esc(v)}">`).join('')}</datalist>`;
  // これまでに入れた文献（同じ表記は1つにまとめる）
  const docs = []; for (const e of S.lit) { const k = composeRef(upgradeLit({ ...e })); if (k && !docs.some(d => d.k === k)) docs.push({ k, e: upgradeLit({ ...e }) }); }
  docs.sort((a, b) => a.k.localeCompare(b.k));
  // よく使うものから並べる
  const byFreq = arr => { const m = new Map(); arr.filter(Boolean).forEach(v => m.set(v, (m.get(v) || 0) + 1)); return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'ja')).map(x => x[0]); };
  const authorsAll = byFreq(S.lit.flatMap(e => upgradeLit({ ...e }).authors.map(a => a.trim())));
  const litU = S.lit.map(e => upgradeLit({ ...e }));
  const journals = byFreq(litU.map(e => e.ref_journal.trim()));
  // 号数は、掲載誌ごとに（掲載誌が空ならすべて）
  const issuesOf = j => { const l = litU.filter(e => e.ref_issue.trim() && (!j || e.ref_journal.trim() === j)).map(e => e.ref_issue.trim()); return [...new Set(l)].sort((a, b) => a.localeCompare(b, 'ja', { numeric: true })); };
  const years = [...new Set(litU.map(e => String(e.ref_year || '')).filter(Boolean))].sort().reverse();
  const locs = [...new Set([...S.lit, ...live()].map(e => e.locality).filter(Boolean))];
  const { el, close } = openSheet(isNew ? '文献記録を追加' : '文献記録', `
    <p class="note">論文・報告・図鑑などに載っている記録です。自分の記録（採集・観察）とは別に保存し、件数にも入りません。地図では「文」の四角いピンで表示します。</p>
    <h3>種</h3>
    <div class="flags"><button type="button" class="chip" id="l-noja" aria-pressed="${!!w.no_ja}">和名なし</button></div>
    <label class="f" for="l-name_ja">和名</label><input type="text" id="l-name_ja" list="l-dl-nja" autocomplete="off">${dl('l-dl-nja', lists.name, 0)}
    ${sciInputs('l')}<datalist id="l-dl-genus">${[...new Set(lists.name.map(p => splitSci(p[1]).genus).filter(Boolean))].sort().map(g => `<option value="${esc(g)}">`).join('')}</datalist>
    <p class="note">登録した種や自分の記録にある種名を入れると、目・科・亜科が自動で入ります。</p>
    <details id="l-taxa"><summary>分類（目・科・亜科）</summary><div class="grid2">
      ${['order', 'family', 'subfamily'].map(t => { const n = { order: '目', family: '科', subfamily: '亜科' }[t]; return `
      <div><label class="f" for="l-${t}_ja">${n}（和名）</label><input type="text" id="l-${t}_ja" list="l-dl-${t}-ja" autocomplete="off">${dl(`l-dl-${t}-ja`, lists[t], 0)}</div>
      <div><label class="f" for="l-${t}_sci">${n}（学名）</label><input type="text" id="l-${t}_sci" list="l-dl-${t}-sci" autocomplete="off" autocapitalize="off" spellcheck="false">${dl(`l-dl-${t}-sci`, lists[t], 1)}</div>`; }).join('')}
    </div><div style="height:10px"></div></details>
    <h3>記載文献</h3>
    ${docs.length ? `<label class="f" for="l-doc">これまでに入れた文献から選ぶ</label><select id="l-doc"><option value="">選ぶと下の欄に入ります</option>${docs.map((d, i) => `<option value="${i}">${esc(d.k.length > 60 ? d.k.slice(0, 60) + '…' : d.k)}</option>`).join('')}</select>` : ''}
    <label class="f" for="l-ref_title">文献名</label><input type="text" id="l-ref_title" autocomplete="off" placeholder="例：高尾山の甲虫相">
    <label class="f">著者</label>
    <div id="l-authors"></div>
    <datalist id="l-dl-au">${authorsAll.map(a => `<option value="${esc(a)}">`).join('')}</datalist>
    <div class="row" style="margin-top:6px"><button type="button" class="btn sm" id="l-auadd">＋ 著者を追加</button>
    ${authorsAll.length ? `<select id="l-ausel" aria-label="これまでの著者から選ぶ" style="flex:1;width:auto"><option value="">これまでの著者から選ぶ</option>${authorsAll.map(a => `<option>${esc(a)}</option>`).join('')}</select>` : ''}</div>
    <div class="grid2">
      <div><label class="f" for="l-ref_year">発行年</label><input type="number" id="l-ref_year" list="l-dl-year" inputmode="numeric" min="1700" max="2100"><datalist id="l-dl-year">${years.map(y => `<option value="${esc(y)}">`).join('')}</datalist></div>
    </div>
    <label class="f" for="l-ref_journal">掲載誌</label><input type="text" id="l-ref_journal" list="l-dl-jn" autocomplete="off" placeholder="例：月刊むし"><datalist id="l-dl-jn">${journals.map(v => `<option value="${esc(v)}">`).join('')}</datalist>
    ${journals.length ? `<select id="l-jsel" aria-label="これまでの掲載誌から選ぶ" style="margin-top:6px"><option value="">これまでの掲載誌から選ぶ（${journals.length}誌）</option>${journals.map(j => `<option>${esc(j)}</option>`).join('')}</select>` : ''}
    <div class="grid2">
      <div><label class="f" for="l-ref_issue">号数（巻・号）</label><input type="text" id="l-ref_issue" list="l-dl-is" autocomplete="off" placeholder="例：230 / 45(3)"><datalist id="l-dl-is"></datalist>
        <select id="l-isel" aria-label="これまでの号数から選ぶ" style="margin-top:6px"></select></div>
      <div><label class="f" for="l-ref_pages">ページ</label><input type="text" id="l-ref_pages" autocomplete="off" inputmode="text" placeholder="例：12–15"></div>
    </div>
    <p class="note" id="l-refview"></p>
    <h3>産地</h3>
    <div class="grid2">
      <div><label class="f" for="l-prefecture">都道府県</label><input type="text" id="l-prefecture"></div>
      <div><label class="f" for="l-city">市区町村</label><input type="text" id="l-city"></div>
    </div>
    <label class="f" for="l-locality">地点名（文献の表記）</label><input type="text" id="l-locality" list="l-dl-loc" autocomplete="off">${`<datalist id="l-dl-loc">${locs.map(r => `<option value="${esc(r)}">`).join('')}</datalist>`}
    <label class="f" for="l-collector">採集者</label><input type="text" id="l-collector">
    <h3>時期</h3>
    <label class="f" for="l-date_text">日付（文献の表記のまま）</label><input type="text" id="l-date_text" placeholder="例：1985.VII.3 / 1985年7〜8月">
    <p class="note">日付を入れると、下の年・月・日を自動で入れます。月が入っている記録は、種のページの時期のグラフに出ます。</p>
    <div class="grid2">
      <div><label class="f" for="l-year">年</label><input type="number" id="l-year" inputmode="numeric" min="1600" max="2100"></div>
      <div><label class="f" for="l-day">日</label><input type="number" id="l-day" inputmode="numeric" min="1" max="31"></div>
      <div><label class="f" for="l-month">月</label><select id="l-month"><option value="">不明</option>${ROMAN.map((r, i) => `<option value="${i + 1}">${i + 1}月（${r}）</option>`).join('')}</select></div>
      <div><label class="f" for="l-month_to">〜月（期間のとき）</label><select id="l-month_to"><option value=""></option>${ROMAN.map((r, i) => `<option value="${i + 1}">${i + 1}月（${r}）</option>`).join('')}</select></div>
      <div><label class="f" for="l-count">個体数（わかれば）</label><input type="number" id="l-count" inputmode="numeric" min="1"></div>
    </div>
    <h3>地図の位置</h3>
    ${coordInputs('l')}
    <div class="seg" id="l-src" style="margin-top:8px"><button type="button" data-v="ref">文献に座標がある</button><button type="button" data-v="guess">地名から推定</button></div>
    <div class="row" style="margin-top:8px"><button type="button" class="btn sm" id="l-pick">地図で位置を選ぶ</button><span class="note" id="l-pos"></span></div>
    <h3>メモ</h3>
    <textarea id="l-memo" placeholder="個体数、雌雄、環境、文献の中の図版番号など"></textarea>
    <div class="sh-foot"><button type="button" class="btn pri" id="l-ok">保存</button><button type="button" class="btn" id="l-next">保存して同じ文献で続けて追加</button>${isNew ? '' : '<button type="button" class="btn dng" id="l-del">削除</button>'}</div>`, { save: '保存' });
  const sh = el.closest('.sheet') || $('#sheet');
  const F = [...TAXA, 'prefecture', 'city', 'locality', 'date_text', 'collector', 'ref_title', 'ref_year', 'ref_journal', 'ref_issue', 'ref_pages', 'memo', 'year', 'month', 'month_to', 'day', 'count'];
  const NUMF = ['year', 'month', 'month_to', 'day', 'count', 'ref_year'];
  // 著者の欄（何人でも）
  const drawAuthors = () => {
    if (!w.authors.length) w.authors = [''];
    $('#l-authors', el).innerHTML = w.authors.map((a, i) => `<div class="row au-row"><span class="muted" style="width:3em">${i + 1}人目</span><input type="text" class="l-au" data-i="${i}" list="l-dl-au" value="${esc(a)}" autocomplete="off" style="flex:1" aria-label="著者${i + 1}"><button type="button" class="btn sm" data-aurm="${i}" aria-label="著者${i + 1}を消す">✕</button></div>`).join('');
    $$('.l-au', el).forEach(inp => inp.addEventListener('input', () => { w.authors[+inp.dataset.i] = inp.value; refView(); }));
    $$('[data-aurm]', el).forEach(b => b.onclick = () => { w.authors.splice(+b.dataset.aurm, 1); drawAuthors(); refView(); });
  };
  const refView = () => { const r = composeRef({ ...w, ref_title: $('#l-ref_title', el).value.trim(), ref_year: $('#l-ref_year', el).value, ref_source: composeSource({ ref_journal: jIn.value, ref_issue: iIn.value, ref_pages: $('#l-ref_pages', el).value }), authors: w.authors.map(a => a.trim()) }); $('#l-refview', el).textContent = r ? `表記：${r}` : ''; };
  // これまでの著者から選ぶ：空いている欄があればそこへ、なければ欄を増やす
  const auSel = $('#l-ausel', el);
  if (auSel) auSel.onchange = () => {
    const a = auSel.value; auSel.value = ''; if (!a) return;
    if (w.authors.some(x => x.trim() === a)) return toast(`${a} はもう入っています`);
    const i = w.authors.findIndex(x => !x.trim());
    if (i >= 0) w.authors[i] = a; else w.authors.push(a);
    drawAuthors(); refView();
  };
  // これまでの掲載誌・号数から選ぶ（号数の一覧は、入っている掲載誌のものに絞る）
  const jIn = $('#l-ref_journal', el), iIn = $('#l-ref_issue', el), jSel = $('#l-jsel', el), iSel = $('#l-isel', el);
  const fillIssues = () => {
    const l = issuesOf(jIn.value.trim());
    $('#l-dl-is', el).innerHTML = l.map(v => `<option value="${esc(v)}">`).join('');
    iSel.innerHTML = `<option value="">${l.length ? `号数を選ぶ（${l.length}）` : '選べる号数なし'}</option>` + l.map(v => `<option>${esc(v)}</option>`).join('');
    iSel.disabled = !l.length;
  };
  if (jSel) jSel.onchange = () => {
    const j = jSel.value; jSel.value = ''; if (!j) return;
    jIn.value = j; fillIssues(); refView();
  };
  iSel.onchange = () => { const v = iSel.value; iSel.value = ''; if (!v) return; iIn.value = v; refView(); $('#l-ref_pages', el).focus(); };
  jIn.addEventListener('input', fillIssues);
  $('#l-auadd', el).onclick = () => { w.authors.push(''); drawAuthors(); const l = $$('.l-au', el); l[l.length - 1].focus(); };
  ['l-ref_title', 'l-ref_year', 'l-ref_journal', 'l-ref_issue', 'l-ref_pages'].forEach(id => $('#' + id, el).addEventListener('input', refView));
  const docSel = $('#l-doc', el);
  if (docSel) docSel.onchange = () => {
    const d = docs[+docSel.value]; if (!d) return;
    $('#l-ref_title', el).value = d.e.ref_title || ''; $('#l-ref_year', el).value = d.e.ref_year || ''; for (const k of ['ref_journal', 'ref_issue', 'ref_pages']) $('#l-' + k, el).value = d.e[k] || ''; fillIssues();
    w.authors = [...d.e.authors]; drawAuthors(); refView();
  };
  bindSci('l', el); bindCoord('l', el); linkTaxa('l', el); $('#l-genus', el).setAttribute('list', 'l-dl-genus');
  const put = () => { drawAuthors(); refView(); for (const k of F) $('#l-' + k, el).value = w[k] || ''; $('#l-lat', el).value = w.lat ?? ''; $('#l-lon', el).value = w.lon ?? ''; fillIssues(); refView(); refresh(); };
  const read = () => { for (const k of F) { const v = $('#l-' + k, el).value.trim(); w[k] = NUMF.includes(k) ? (v === '' ? '' : Number(v)) : v; } const la = $('#l-lat', el).value, lo = $('#l-lon', el).value; w.lat = la === '' ? null : +la; w.lon = lo === '' ? null : +lo; if (w.no_ja) w.name_ja = ''; };
  const refresh = () => {
    const nj = $('#l-name_ja', el); nj.disabled = !!w.no_ja; nj.placeholder = w.no_ja ? '和名なし' : '例：ルリボシカミキリ';
    $$('#l-src button', el).forEach(b => b.setAttribute('aria-pressed', b.dataset.v === w.lat_src));
    $('#l-pos', el).textContent = w.lat != null ? coordText(w.lat, w.lon) : '位置なし（地図には出ません）';
  };
  // 種名から分類を埋める（登録した種 → 自分の記録 → 文献記録の順）
  const fillTaxa = () => {
    read();
    const src = findReg(w) || [...live(), ...S.lit].filter(x => x.id !== w.id).reverse().find(x => sameSp(x, w));
    if (!src) return;
    let n = 0; for (const k of TAXA) if (!w[k] && src[k]) { w[k] = src[k]; n++; }
    if (src.no_ja && !w.name_ja) w.no_ja = true;
    $('#l-noja', el).setAttribute('aria-pressed', !!w.no_ja);
    if (n) put();
  };
  // 日付の表記から年・月・日を入れる（空の欄だけ）
  $('#l-date_text', el).addEventListener('change', () => {
    const d = parseLooseDate($('#l-date_text', el).value);
    for (const k of ['year', 'month', 'month_to', 'day']) if (d[k] !== '' && !$('#l-' + k, el).value) $('#l-' + k, el).value = d[k];
  });
  $('#l-name_ja', el).addEventListener('change', fillTaxa); $('#l-name_sci', el).addEventListener('change', fillTaxa);
  for (const t of ['order', 'family', 'subfamily']) for (const i of [0, 1]) {
    const a = $(`#l-${t}_${i ? 'sci' : 'ja'}`, el), b = $(`#l-${t}_${i ? 'ja' : 'sci'}`, el);
    a.addEventListener('change', () => { const p = lists[t].find(x => x[i] === a.value.trim()); if (p && !b.value) b.value = p[1 - i] || ''; });
  }
  $('#l-noja', el).onclick = () => { w.no_ja = !w.no_ja; $('#l-noja', el).setAttribute('aria-pressed', w.no_ja); if (w.no_ja) $('#l-name_ja', el).value = ''; refresh(); };
  $$('#l-src button', el).forEach(b => b.onclick = () => { w.lat_src = b.dataset.v; refresh(); });
  // 座標から都道府県・市区町村を入れる（どちらも空のときだけ。電波がなければ、保存後に電波が入ったとき）
  const geoFill = async () => {
    const la = $('#l-lat', el).value, lo = $('#l-lon', el).value, pe = $('#l-prefecture', el), ci = $('#l-city', el);
    if (la === '' || lo === '' || !navigator.onLine || pe.value.trim() || ci.value.trim()) return;
    try { const g = await reverseGeocode(+la, +lo); if (g && !pe.value.trim() && !ci.value.trim()) { pe.value = g.prefecture; ci.value = g.city; w.geo_checked = `${+la},${+lo}`; } } catch {}
  };
  let geoT = null;
  const onCoord = () => { read(); refresh(); clearTimeout(geoT); geoT = setTimeout(geoFill, 700); };
  $('#l-lat', el).addEventListener('input', onCoord); $('#l-lon', el).addEventListener('input', onCoord);
  $('#l-pick', el).onclick = () => {
    read(); sh.hidden = true;
    S.fn.startCursor({
      title: '文献の産地に十字を合わせてください',
      at: w.lat != null ? { lat: w.lat, lon: w.lon, zoom: 14 } : null,
      onCancel: () => { sh.hidden = false; },
      actions: [{ label: 'この位置にする', cls: 'pri', fn: async p => {
        sh.hidden = false; w.lat = p.lat; w.lon = p.lon; if (w.lat_src === 'ref' && !$('#l-lat', el).value) w.lat_src = 'guess'; put();
        geoFill();
      } }],
    });
  };
  put();
  const save = async () => {
    const ce = coordError(el); if (ce) { toast(ce); return false; }
    read();
    if (!w.name_ja && !w.name_sci) { toast('和名か学名を入れてください'); return false; }
    w.authors = w.authors.map(a => a.trim()).filter(Boolean);
    w.ref_source = composeSource(w);
    w.ref = composeRef(w);
    if (w.month_to && !w.month) { toast('期間のときは、始まりの月も選んでください'); return false; }
    if ((w.lat == null) !== (w.lon == null) || (w.lat != null && (!Number.isFinite(w.lat) || !Number.isFinite(w.lon)))) { toast('緯度と経度は両方入れるか、両方空にしてください'); return false; }
    w.updated_at = stamp();
    await db.put('lit', { ...w });
    const i = S.lit.findIndex(x => x.id === w.id); if (i >= 0) S.lit[i] = { ...w }; else S.lit.push({ ...w });
    S.fn.renderMarkers(); S.fn.renderList();
    return true;
  };
  const ok = async () => { if (await save()) { close(); goBack(); toast(isNew ? '文献記録を追加しました' : '保存しました'); } };
  $('#sh-save').onclick = ok; $('#l-ok', el).onclick = ok;
  $('#l-next', el).onclick = async () => {
    if (!(await save())) return;
    close(); toast('保存しました。同じ文献・産地で次の種を入れてください');
    goBack();
    openLit(null, { _from: back, ref_title: w.ref_title, authors: [...w.authors], ref_year: w.ref_year, ref_journal: w.ref_journal, ref_issue: w.ref_issue, ref_pages: w.ref_pages, ref_source: w.ref_source, prefecture: w.prefecture, city: w.city, locality: w.locality, date_text: w.date_text, year: w.year, month: w.month, month_to: w.month_to, day: w.day, collector: w.collector, lat: w.lat, lon: w.lon, lat_src: w.lat_src });
  };
  if (!isNew) $('#l-del', el).onclick = async () => {
    const v = await ask('文献記録を削除しますか？', `<p>${esc(litTitle(w))}</p>`, [{ label: 'やめる', value: false }, { label: '削除', value: true, cls: 'dng' }]);
    if (!v) return;
    const old = S.lit.find(x => x.id === w.id);
    await db.del('lit', w.id); S.lit = S.lit.filter(x => x.id !== w.id); close(); goBack(); S.fn.renderMarkers(); S.fn.renderList();
    toast('削除しました', { label: '元に戻す', fn: async () => { await db.put('lit', old); S.lit.push(old); S.fn.renderMarkers(); S.fn.renderList(); } });
  };
}

// 近くの文献記録（記録画面などで使える）
