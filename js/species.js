// 種ごとのまとめ（自分の目録）と、年ごとの集計
import { splitSci } from './sciname.js';
import { romanDate, coordText, litMonths } from './format.js';
import { TILE_URL, ATTRIBUTION } from './tiles.js';
import { $, $$, esc, S, live, speciesKey, recordRow, fillThumbs, freeUrls, openSheet, familyColor } from './ui.js';
import { openRename } from './rename.js';
import { findReg, openReg } from './registry.js';
import { litOfSpecies, openLit, litTitle, litWhen } from './lit.js';

let q = '', gq = '';
let show = 'all'; // all | rec | reg（未記録）
let miniMap = null;

// 種ごとにまとめる
export function speciesList() {
  const m = new Map();
  for (const r of live()) {
    if (!r.name_ja && !r.name_sci) continue;
    const k = speciesKey(r);
    if (!m.has(k)) m.set(k, { key: k, recs: [] });
    m.get(k).recs.push(r);
  }
  const used = new Set();
  const out = [...m.values()].map(s => {
    // 分類は、空でない最新の値を使う
    const byNew = [...s.recs].sort((a, b) => (b.updated_at || '').localeCompare(a.updated_at || ''));
    const pick = k => (byNew.find(r => r[k]) || {})[k] || '';
    const latest = { ...byNew[0] };
    for (const k of ['name_ja', 'name_sci', 'order_ja', 'order_sci', 'family_ja', 'family_sci', 'subfamily_ja', 'subfamily_sci']) latest[k] = pick(k);
    const dates = s.recs.map(r => r.date).filter(Boolean).sort();
    return {
      ...s, name_ja: latest.name_ja, name_sci: latest.name_sci,
      order: latest.order_ja || latest.order_sci || '', order_sci: latest.order_sci, family: latest.family_ja || latest.family_sci || '', family_sci: latest.family_sci,
      subfamily: latest.subfamily_ja || latest.subfamily_sci || '', subfamily_sci: latest.subfamily_sci, sample: latest,
      n: s.recs.length, ind: s.recs.reduce((a, r) => a + (Number(r.count) || 1), 0), first: dates[0], last: dates[dates.length - 1],
    };
  }).map(s => { const reg = findReg(s); if (reg) used.add(reg.id); return { ...s, reg }; });
  // 登録しただけで、まだ記録のない種
  for (const e of S.species) {
    if (used.has(e.id)) continue;
    out.push({ key: 'reg:' + e.id, recs: [], reg: e, name_ja: e.name_ja, name_sci: e.name_sci,
      order: e.order_ja || e.order_sci || '', order_sci: e.order_sci, family: e.family_ja || e.family_sci || '', family_sci: e.family_sci,
      subfamily: e.subfamily_ja || e.subfamily_sci || '', subfamily_sci: e.subfamily_sci, sample: e, n: 0, ind: 0 });
  }
  // 文献記録をつなげる。文献にしかない種も一覧に出す
  const usedLit = new Set();
  for (const s of out) { s.lit = litOfSpecies(s); s.lit.forEach(e => usedLit.add(e.id)); }
  const rest = new Map();
  for (const e of S.lit) {
    if (usedLit.has(e.id) || (!e.name_ja && !e.name_sci)) continue;
    const k = 'lit:' + speciesKey(e);
    if (!rest.has(k)) rest.set(k, []);
    rest.get(k).push(e);
  }
  for (const [k, list] of rest) {
    const e = list[list.length - 1];
    out.push({ key: k, recs: [], lit: list, reg: null, name_ja: e.name_ja, name_sci: e.name_sci,
      order: e.order_ja || e.order_sci || '', order_sci: e.order_sci, family: e.family_ja || e.family_sci || '', family_sci: e.family_sci,
      subfamily: e.subfamily_ja || e.subfamily_sci || '', subfamily_sci: e.subfamily_sci, sample: e, n: 0, ind: 0 });
  }
  return out;
}

export function renderSpecies() {
  const box = $('#sp');
  if (!$('#sp-q', box)) {
    box.innerHTML = `<div class="grid2"><div><label class="f" for="sp-q">種名・科名など</label><input type="search" id="sp-q" placeholder="和名・学名・科名" aria-label="種の絞り込み"></div>
      <div><label class="f" for="sp-g">属名</label><input type="search" id="sp-g" list="sp-dl-g" autocomplete="off" autocapitalize="words" spellcheck="false" placeholder="例：Rosalia"><datalist id="sp-dl-g"></datalist></div></div>
      <div class="row" style="margin:10px 0"><button type="button" class="btn sm pri" id="sp-add">種を登録</button><button type="button" class="btn sm" id="sp-year">年ごとの集計</button></div>
      <div class="seg" id="sp-show" style="margin-bottom:6px">${[['all', 'すべて'], ['rec', '記録あり'], ['reg', '未記録']].map(([v, n]) => `<button type="button" data-v="${v}" aria-pressed="${show === v}">${n}</button>`).join('')}</div>
      <div id="sp-tree"></div>`;
    $('#sp-add').onclick = () => openReg({}, { onSaved: () => renderSpecies() });
    $$('#sp-show button').forEach(b => b.onclick = () => { show = b.dataset.v; $$('#sp-show button').forEach(x => x.setAttribute('aria-pressed', x === b)); tree(); });
    $('#sp-q').addEventListener('input', e => { q = e.target.value.trim().toLowerCase(); tree(); });
    $('#sp-g').addEventListener('input', e => { gq = e.target.value.trim().toLowerCase(); tree(); });
    $('#sp-year').onclick = openYears;
  }
  tree();
}

function tree() {
  let list = speciesList();
  const nReg = list.filter(s => !s.n).length;
  $('#spCount').textContent = `${list.length - nReg}種${nReg ? `（ほかに未記録${nReg}種）` : ''}`;
  if (show === 'rec') list = list.filter(s => s.n); else if (show === 'reg') list = list.filter(s => !s.n);
  $('#sp-dl-g').innerHTML = [...new Set(list.map(s => splitSci(s.name_sci).genus).filter(Boolean))].sort().map(g => `<option value="${esc(g)}">`).join('');
  if (gq) list = list.filter(s => splitSci(s.name_sci).genus.toLowerCase() === gq);
  if (q) list = list.filter(s => [s.name_ja, s.name_sci, s.order, s.order_sci, s.family, s.family_sci, s.subfamily, s.subfamily_sci].some(v => (v || '').toLowerCase().includes(q)));
  if (!list.length) { $('#sp-tree').innerHTML = `<p class="empty">${show === 'reg' && !q && !gq ? '未記録の種はありません。「種を登録」で、まだ採っていない種を登録できます' : live().length || S.species.length ? '当てはまる種がありません' : 'まだ記録がありません'}</p>`; return; }
  // 目 → 科 → 亜科
  const sortKey = s => [s.order_sci || s.order || '~', s.family_sci || s.family || '~', s.subfamily_sci || s.subfamily || '~', s.name_sci || s.name_ja].join('|');
  list.sort((a, b) => sortKey(a).localeCompare(sortKey(b)));
  let html = '', o = null, f = null, sf = null;
  for (const s of list) {
    if (s.order !== o) { o = s.order; f = sf = null; html += `<h2 class="tx-o">${esc(o || '目が未入力')}${s.order_sci && s.order !== s.order_sci ? ` <small>${esc(s.order_sci)}</small>` : ''}</h2>`; }
    if (s.family !== f) { f = s.family; sf = null; html += `<h3 class="tx-f"><i class="dot" style="background:${familyColor(s.sample)}"></i>${esc(f || '科が未入力')}${s.family_sci && s.family !== s.family_sci ? ` <small>${esc(s.family_sci)}</small>` : ''}</h3>`; }
    if (s.subfamily !== sf) { sf = s.subfamily; if (sf) html += `<div class="tx-s">${esc(sf)}${s.subfamily_sci && sf !== s.subfamily_sci ? ` <small>${esc(s.subfamily_sci)}</small>` : ''}</div>`; }
    html += `<button type="button" class="sp-row" data-k="${esc(s.key)}"><span><b>${s.name_ja ? esc(s.name_ja) : '<span class="muted">和名なし</span>'}</b> <i>${esc(s.name_sci || '')}</i></span>${s.n ? `<span class="muted">${s.n}件・${s.ind}個体${s.lit.length ? `<br><span class="badge lit">文献${s.lit.length}</span>` : ''}</span>` : s.lit.length ? `<span class="badge lit">文献のみ ${s.lit.length}</span>` : '<span class="badge wait2">未記録</span>'}</button>`;
  }
  $('#sp-tree').innerHTML = html;
  $$('.sp-row').forEach(b => b.onclick = () => openSpecies(b.dataset.k));
}

// 時期のグラフ（月ごと）。自分の記録は個体数、文献記録は記録の件数
let graphMode = 'both';
function monthData(recs, lit) {
  const own = Array(12).fill(0), ref = Array(12).fill(0);
  for (const r of recs) { const mo = Number((r.date || '').slice(5, 7)); if (mo) own[mo - 1] += Number(r.count) || 1; }
  let noMonth = 0;
  for (const e of lit) { const ms = litMonths(e); if (!ms.length) noMonth++; ms.forEach(m => { ref[m - 1] += 1; }); }
  return { own, ref, noMonth };
}
function monthBars(recs, lit, mode) {
  const { own, ref, noMonth } = monthData(recs, lit);
  const showOwn = mode !== 'lit' && recs.length, showRef = mode !== 'own' && lit.length;
  const mo = Math.max(...own, 1), mr = Math.max(...ref, 1);
  const cell = i => {
    const bars = [];
    if (showOwn) bars.push(`<div class="bc"><b>${own[i] || ''}</b><i style="height:${own[i] / mo * 100}%"></i></div>`);
    if (showRef) bars.push(`<div class="bc lit"><b>${ref[i] || ''}</b><i style="height:${ref[i] / mr * 100}%"></i></div>`);
    return `<div class="mb" title="${i + 1}月${showOwn ? ` 自分の記録${own[i]}個体` : ''}${showRef ? ` 文献${ref[i]}件` : ''}">${bars.join('')}</div>`;
  };
  return `<div class="mbars g2" role="img" aria-label="月ごとの時期">${own.map((_, i) => cell(i)).join('')}${own.map((_, i) => `<span>${i + 1}</span>`).join('')}</div>
    <div class="legend" style="margin-top:6px">${showOwn ? '<span><i style="background:var(--acc)"></i>自分の記録（個体数）</span>' : ''}${showRef ? '<span><i style="background:var(--lit)"></i>文献記録（件数）</span>' : ''}</div>
    ${showOwn && showRef ? '<p class="muted" style="margin:2px 0 0;font-size:13px">2本の棒は、それぞれの一番多い月を同じ高さにしています</p>' : ''}
    ${showRef && noMonth ? `<p class="muted" style="margin:2px 0 0;font-size:13px">時期のわからない文献記録${noMonth}件は入っていません</p>` : ''}`;
}
// グラフの欄（切り替えつき）
function graphSection(recs, lit) {
  const hasRef = lit.some(e => litMonths(e).length);
  const modes = [recs.length && ['own', '自分の記録'], hasRef && ['lit', '文献'], recs.length && hasRef && ['both', '両方']].filter(Boolean);
  if (!modes.length) return lit.length ? '<h3>時期</h3><p class="muted">文献記録に時期（月）が入っていません</p>' : '';
  let mode = modes.some(m => m[0] === graphMode) ? graphMode : modes[modes.length - 1][0];
  return `<h3>時期（月ごと）</h3>${modes.length > 1 ? `<div class="seg" id="g-mode" style="margin-bottom:4px">${modes.map(([v, n]) => `<button type="button" data-v="${v}" aria-pressed="${v === mode}">${n}</button>`).join('')}</div>` : ''}
    <div id="g-bars">${monthBars(recs, lit, mode)}</div>`;
}
function bindGraph(el, recs, lit) {
  $$('#g-mode button', el).forEach(b => b.onclick = () => {
    graphMode = b.dataset.v;
    $$('#g-mode button', el).forEach(x => x.setAttribute('aria-pressed', x === b));
    $('#g-bars', el).innerHTML = monthBars(recs, lit, graphMode);
  });
}

export function openSpecies(key) {
  const s = speciesList().find(x => x.key === key);
  if (!s) return;
  if (!s.n) return openNoRec(s);
  const recs = s.recs.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  const places = new Map();
  for (const r of recs) { const k = r.locality || `${r.prefecture}${r.city}` || coordText(r.lat, r.lon); places.set(k, (places.get(k) || 0) + 1); }
  const { el, close } = openSheet(s.name_ja || s.name_sci, `
    <p class="sp-sci"><i>${esc(s.name_sci || '')}</i></p>
    <p class="muted">${esc([s.order, s.family, s.subfamily].filter(Boolean).join(' / '))}</p>
    ${s.reg && s.reg.memo ? `<div class="card" style="white-space:pre-wrap">${esc(s.reg.memo)}</div>` : ''}
    <div class="stats"><div><b>${s.n}</b>件</div><div><b>${s.ind}</b>個体</div><div><b>${places.size}</b>地点</div></div>
    <p class="muted">初めての記録 ${esc(romanDate(s.first))}　最後の記録 ${esc(romanDate(s.last))}</p>
    ${graphSection(recs, s.lit)}
    <h3>記録した場所</h3><div id="sp-map" class="minimap"></div>
    <div class="row" style="margin-top:8px"><button type="button" class="btn sm" id="sp-onmap">大きな地図で見る</button><button type="button" class="btn sm" id="sp-rename">学名を一括で書き換える</button><button type="button" class="btn sm" id="sp-reg">${s.reg ? '登録した情報を編集' : 'この種の情報を登録'}</button><button type="button" class="btn sm" id="sp-litadd">文献記録を追加</button></div>
    <h3>記録の一覧</h3><ul class="rlist" id="sp-list" style="padding:0"></ul>
    ${litSection(s.lit)}`, { onClose: () => { if (miniMap) { miniMap.remove(); miniMap = null; } } });
  const ul = $('#sp-list', el);
  ul.innerHTML = recs.map(r => recordRow({ ...r, _dateText: romanDate(r.date) })).join('');
  $$('li[data-id]', ul).forEach(li => li.onclick = () => { close(); S.fn.openRecord(S.records.find(r => r.id === li.dataset.id), false); });
  fillThumbs(ul);
  bindLit(el, close);
  bindGraph(el, recs, s.lit);
  $('#sp-onmap', el).onclick = () => { close(); S.fn.focusRecords(recs, `${s.name_ja || s.name_sci}の記録`); };
  $('#sp-rename', el).onclick = () => { close(); openRename(s.name_sci); };
  $('#sp-litadd', el).onclick = () => { close(); openLit(null, taxaOf(s.sample)); };
  $('#sp-reg', el).onclick = () => { close(); openReg(s.reg || Object.fromEntries(['name_ja', 'no_ja', 'name_sci', 'order_ja', 'order_sci', 'family_ja', 'family_sci', 'subfamily_ja', 'subfamily_sci'].map(k => [k, s.sample[k] || ''])), { onSaved: () => renderSpecies() }); };
  const pts = recs.filter(r => r.lat != null).map(r => [r.lat, r.lon]);
  setTimeout(() => {
    miniMap = L.map($('#sp-map', el), { zoomControl: false, attributionControl: true });
    L.tileLayer(TILE_URL, { maxZoom: 18, crossOrigin: true, attribution: ATTRIBUTION }).addTo(miniMap);
    miniMap.attributionControl.setPrefix(false);
    pts.forEach(p => L.circleMarker(p, { radius: 7, color: '#fff', weight: 2, fillColor: '#1f7fb8', fillOpacity: 1 }).addTo(miniMap));
    const lp = s.lit.filter(e => e.lat != null).map(e => [e.lat, e.lon]);
    lp.forEach(p => L.marker(p, { icon: L.divIcon({ className: '', html: '<div class="lpin" style="width:16px;height:16px;font-size:9px">文</div>', iconSize: [16, 16], iconAnchor: [8, 8] }) }).addTo(miniMap));
    pts.push(...lp);
    if (pts.length) miniMap.fitBounds(pts, { padding: [24, 24], maxZoom: 13 }); else miniMap.setView([36.2, 138.2], 5);
  }, 30);
}

const taxaOf = x => Object.fromEntries(['name_ja', 'no_ja', 'name_sci', 'order_ja', 'order_sci', 'family_ja', 'family_sci', 'subfamily_ja', 'subfamily_sci'].map(k => [k, x[k] || (k === 'no_ja' ? false : '')]));
// 文献記録の欄（種のページ）
function litSection(lit) {
  if (!lit.length) return '';
  return `<h3>文献記録（${lit.length}件）</h3><ul class="rlist" style="padding:0">${lit.map(e => `<li data-lid="${esc(e.id)}" class="litrow"><span class="lmark">文</span><div>
    <div class="meta">${esc([(e.prefecture || '') + (e.city || ''), e.locality].filter(Boolean).join(' '))}${litWhen(e) ? `　${esc(litWhen(e))}` : ''}</div>
    <div class="meta">${esc(e.ref || '')}</div></div><div>${e.lat == null ? '<span class="badge wait">位置なし</span>' : ''}</div></li>`).join('')}</ul>`;
}
function bindLit(el, close) {
  $$('li[data-lid]', el).forEach(li => li.onclick = () => { close(); openLit(S.lit.find(e => e.id === li.dataset.lid)); });
}

// まだ自分の記録がない種（登録だけ、または文献記録だけ）
function openNoRec(s) {
  const e = s.reg || s.sample;
  const { el, close } = openSheet(s.name_ja || s.name_sci, `
    <p class="sp-sci"><i>${esc(s.name_sci || '')}</i>${e.no_ja ? ' <span class="badge wait2">和名なし</span>' : ''}</p>
    <p class="muted">${esc([s.order, s.family, s.subfamily].filter(Boolean).join(' / '))}</p>
    <p>${s.lit.length ? `<span class="badge lit">文献のみ</span>　自分の記録はまだありません。` : '<span class="badge wait2">未記録</span>　まだ記録がありません。記録の数には入りません。'}</p>
    ${s.reg && s.reg.memo ? `<div class="card" style="white-space:pre-wrap">${esc(s.reg.memo)}</div>` : ''}
    ${graphSection([], s.lit)}
    ${s.lit.some(x => x.lat != null) ? '<div id="sp-map" class="minimap"></div>' : ''}
    ${litSection(s.lit)}
    <p class="note">初めてこの種を記録すると、${s.reg ? '登録した分類が記録に自動で入り、' : ''}この種のページに記録が並びます。</p>
    <div class="sh-foot"><button type="button" class="btn pri" id="ro-rec">この種を記録する</button><button type="button" class="btn" id="ro-edit">${s.reg ? '登録を編集' : 'この種を登録'}</button><button type="button" class="btn" id="ro-lit">文献記録を追加</button></div>`,
    { onClose: () => { if (miniMap) { miniMap.remove(); miniMap = null; } } });
  bindLit(el, close);
  const taxa = Object.fromEntries(['name_ja', 'no_ja', 'name_sci', 'order_ja', 'order_sci', 'family_ja', 'family_sci', 'subfamily_ja', 'subfamily_sci'].map(k => [k, e[k] || '']));
  $('#ro-rec', el).onclick = () => { close(); S.fn.recordSpecies(taxa); };
  $('#ro-lit', el).onclick = () => { close(); openLit(null, taxa); };
  $('#ro-edit', el).onclick = () => { close(); openReg(s.reg || taxa, { onSaved: () => renderSpecies() }); };
  const lp = s.lit.filter(x => x.lat != null).map(x => [x.lat, x.lon]);
  if (lp.length) setTimeout(() => {
    miniMap = L.map($('#sp-map', el), { zoomControl: false, attributionControl: true });
    L.tileLayer(TILE_URL, { maxZoom: 18, crossOrigin: true, attribution: ATTRIBUTION }).addTo(miniMap);
    miniMap.attributionControl.setPrefix(false);
    lp.forEach(p => L.marker(p, { icon: L.divIcon({ className: '', html: '<div class="lpin" style="width:16px;height:16px;font-size:9px">文</div>', iconSize: [16, 16], iconAnchor: [8, 8] }) }).addTo(miniMap));
    miniMap.fitBounds(lp, { padding: [24, 24], maxZoom: 12 });
  }, 30);
}

// 年ごとの集計
function openYears() {
  const by = new Map();
  for (const r of live()) {
    const y = (r.date || '').slice(0, 4); if (!y) continue;
    if (!by.has(y)) by.set(y, { n: 0, ind: 0, sp: new Set(), loc: new Map(), days: new Set() });
    const o = by.get(y);
    o.n++; o.ind += Number(r.count) || 1; o.days.add(r.date);
    if (r.name_ja || r.name_sci) o.sp.add(speciesKey(r));
    const l = r.locality || `${r.prefecture || ''}${r.city || ''}`;
    if (l) o.loc.set(l, (o.loc.get(l) || 0) + 1);
  }
  const years = [...by.keys()].sort().reverse();
  const mx = Math.max(1, ...years.map(y => by.get(y).n));
  openSheet('年ごとの集計', years.length ? years.map(y => {
    const o = by.get(y);
    const top = [...o.loc.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
    return `<div class="card"><h2>${esc(y)}年</h2>
      <div class="stats"><div><b>${o.n}</b>件</div><div><b>${o.sp.size}</b>種</div><div><b>${o.ind}</b>個体</div><div><b>${o.days.size}</b>日</div></div>
      <div class="hbar"><i style="width:${o.n / mx * 100}%"></i></div>
      <b style="display:block;margin-top:10px">よく行った場所</b>
      <ol class="rank">${top.map(([l, n]) => `<li><span>${esc(l)}</span><span class="muted">${n}件</span></li>`).join('')}</ol></div>`;
  }).join('') : '<p class="empty">まだ記録がありません</p>');
}
