// 採集記録 — 第1〜3段階
import { coordInputs, bindCoord, coordError } from './coord.js';
import { initTaxDict, learnTaxa, linkTaxa } from './taxdict.js';
import * as db from './db.js';
import { romanDate, labelDate, coordText, specimenNo, parseSpecimenNo, today, nowTime, defaultRecordDate, distance, TRAP_METHODS } from './format.js';
import { fillRecord, reverseGeocode } from './geo.js';
import { LAYERS, ATTRIBUTION, tilesFor, bboxAround, OVERVIEW, MAX_TILES, download, removeArea, cachedTileCount, pruneTiles } from './tiles.js';
import { makePhoto } from './photos.js';
import { toCSV, parseCSV, rowToRecord, photoName, plansToCSV, placesToCSV, speciesToCSV, litToCSV, csvToObjects } from './csv.js';
import { applyReg } from './registry.js';
import { renderLit, litIcon, litPopup, bindLitPopup, litOfSpecies, openLit, upgradeLit } from './lit.js';
import { makeLabelPdf } from './labels.js';
import { $, $$, esc, stamp, fmtAcc, recTitle, clean, S, live, ORDERS, familyColor, toast, ask, saveBlob, loadScript, thumbUrl } from './ui.js';
import { renderSearch } from './search.js';
import { renderSpecies } from './species.js';
import { renderCalendar, openPlan } from './calendar.js';
import { bulkRenameCard, openRename } from './rename.js';
import { sciInputs, bindSci } from './sciname.js';
import { startCursor, cursorActive, initCompass, meHtml, drawMe, startNav, drawNav } from './field.js';

const TRASH_DAYS = 30;
const MAX_PHOTOS = 10;

// ---------- 起動 ----------
async function start() {
  S.settings = await db.getSettings();
  document.documentElement.dataset.mode = S.settings.mode;
  S.records = await db.getAll('records');
  S.plans = await db.getAll('plans');
  S.places = await db.getAll('places');
  S.species = await db.getAll('species');
  S.lit = (await db.getAll('lit')).map(upgradeLit);
  // これまでの記録にも、学名を分けた属名・種小名を入れておく（1回だけ）
  for (const st of ['records', 'lit', 'species']) {
    const old = S[st].filter(o => !('epithet' in o));
    if (old.length) await db.putMany(st, old);
  }
  await initTaxDict(); db.setPutHook(learnTaxa);
  if (!S.settings.pinLayers) S.settings.pinLayers = { rec: S.settings.pinShow !== 'places', lit: true, place: S.settings.pinShow !== 'records' };
  Object.assign(S.fn, { openRecord, show, renderMarkers, renderList, saveSettings, openPlace, saveArea, focusRecords, newRecord, syncGeo, saveRecordObj, startCursor, startNav, recordSpecies, openLit });
  await purgeTrash();
  setTimeout(cleanup, 8000);
  initMap();
  initTabs();
  initCompass();
  renderMarkers();
  startGps();
  banners();
  syncGeo();
  window.addEventListener('online', () => { syncGeo(); banners(); });
  window.addEventListener('offline', banners);
  setInterval(syncGeo, 60000);
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
}

async function saveSettings() { await db.saveSettings(S.settings); }

// ---------- 地図 ----------
function initMap() {
  const last = JSON.parse(localStorage.getItem('view') || 'null');
  const m = L.map('map', { zoomControl: false, attributionControl: true, minZoom: 5, maxZoom: 18 })
    .setView(last ? last.c : [36.2, 138.2], last ? last.z : 5);
  m.attributionControl.setPrefix(false);
  S.map = m;
  setMapType(S.settings.mapType || 'std');
  S.layer = L.layerGroup().addTo(m);
  m.on('moveend', () => localStorage.setItem('view', JSON.stringify({ c: m.getCenter(), z: m.getZoom() })));
  // 長押し：その地点にカーソルを出す（カーソル中はその地点へ移動）
  m.on('contextmenu', e => {
    if (cursorActive()) { m.panTo(e.latlng); return; }
    pinCursor({ lat: e.latlng.lat, lon: e.latlng.lng, zoom: m.getZoom() });
  });
  $('#locBtn').onclick = () => { if (S.pos) m.setView([S.pos.lat, S.pos.lon], Math.max(m.getZoom(), 15)); else toast('現在地をまだ取得できていません'); };
  $('#modeBtn').onclick = cycleMode;
  $('#pinBtn').onclick = pinOptions;
  $('#recBtn').onclick = recordHere;
  $('#pickBtn').onclick = () => pinCursor(null);
}

// 地図の種類（標準・航空写真・陰影起伏図）
function setMapType(type) {
  const t = LAYERS[type] ? type : 'std';
  if (S.base) S.base.remove();
  S.base = L.tileLayer(LAYERS[t].url, { maxZoom: 18, maxNativeZoom: LAYERS[t].maxNative, crossOrigin: true, attribution: ATTRIBUTION }).addTo(S.map);
  S.base.bringToBack();
  S.settings.mapType = t;
}

// カーソルで位置を決めてピンを立てる
// 種を決めて記録する（種の登録から）。現在地があればそこ、なければカーソルで選ぶ
function recordSpecies(taxa) {
  const over = {}; for (const k of ['name_ja', 'no_ja', 'name_sci', 'order_ja', 'order_sci', 'family_ja', 'family_sci', 'subfamily_ja', 'subfamily_sci']) over[k] = taxa[k] || (k === 'no_ja' ? false : '');
  if (S.pos) return openRecord(newRecord({ lat: +S.pos.lat.toFixed(6), lon: +S.pos.lon.toFixed(6), gps_accuracy_m: Math.round(S.pos.acc), ...over }), true);
  pinCursor(null, over);
}
function pinCursor(at, over = {}) {
  startCursor({
    title: '十字の位置にピンを立てます（地図をタップすると十字が移ります）',
    at,
    actions: [
      { label: '候補地にする', fn: p => openPlace(p) },
      { label: 'ここに記録', cls: 'pri', fn: p => openRecord(newRecord({ ...p, gps_accuracy_m: null, ...over }), true) },
    ],
  });
}

function setMode(mode) {
  S.settings.mode = mode; document.documentElement.dataset.mode = mode; saveSettings();
  document.querySelector('meta[name=theme-color]').content = mode === 'normal' ? '#f7f5ef' : '#000000';
}
function cycleMode() {
  const order = ['normal', 'night', 'red'], names = { normal: '通常', night: '夜間', red: '赤色' };
  const next = order[(order.indexOf(S.settings.mode) + 1) % 3];
  setMode(next); toast(`表示：${names[next]}`, null, 1500);
}

// ピンの表示と色分け
function pinOptions() {
  const st = S.settings;
  const seg = (name, list, cur) => `<div class="seg" data-g="${name}" style="margin:6px 0 14px">${list.map(([v, n]) => `<button type="button" data-v="${v}" aria-pressed="${cur === v}">${n}</button>`).join('')}</div>`;
  ask('地図の表示', `<b>地図の種類</b>${seg('type', Object.entries(LAYERS).map(([k, v]) => [k, v.name]), st.mapType || 'std')}
    <b>表示するピン</b><div class="row" id="pin-layers" style="margin:6px 0 14px">${[['rec', '自分の記録'], ['lit', '文献記録'], ['place', '候補地']].map(([v, n]) => `<button type="button" class="chip" data-l="${v}" aria-pressed="${!!st.pinLayers[v]}">${n}</button>`).join('')}</div>
    <b>ピンの色分け</b>${seg('color', [['type', '採集・観察'], ['family', '科']], st.pinColor)}<div id="pin-legend"></div>`, [{ label: '閉じる', value: 0, cls: 'pri' }]);
  const legend = () => { $('#pin-legend').innerHTML = pinLegend(); };
  $$('#dlg-b .seg').forEach(g => $$('button', g).forEach(b => b.onclick = () => {
    if (g.dataset.g === 'type') setMapType(b.dataset.v);
    else st.pinColor = b.dataset.v;
    $$('button', g).forEach(x => x.setAttribute('aria-pressed', x === b));
    saveSettings(); renderMarkers(); legend();
  }));
  $$('#pin-layers .chip').forEach(b => b.onclick = () => {
    st.pinLayers[b.dataset.l] = !st.pinLayers[b.dataset.l]; b.setAttribute('aria-pressed', st.pinLayers[b.dataset.l]);
    saveSettings(); renderMarkers();
  });
  legend();
}
function pinLegend() {
  const st = S.settings;
  const shapes = `<div class="legend"><span><i class="tp" style="background:var(--sub)"></i>自分の記録（しずく形）</span><span><b class="lp">文</b>文献記録（四角）</span><span>☆ 候補地</span></div>`;
  if (st.pinColor === 'type') return `<div class="legend"><span><i class="tp" style="background:var(--acc)"></i>採集</span><span><i class="tp" style="background:var(--obs)"></i>観察</span><span><b class="lp">文</b>文献記録</span><span>☆ 候補地</span></div><p class="muted">点線の四角は、位置を地名から推定した文献記録です</p>`;
  const fams = new Map();
  for (const r of live()) { const k = (r.family_sci || r.family_ja || '').trim(); if (!fams.has(k)) fams.set(k, r); }
  for (const r of S.lit) { const k = (r.family_sci || r.family_ja || '').trim(); if (!fams.has(k)) fams.set(k, r); }
  return shapes + `<div class="legend">${[...fams.entries()].map(([k, r]) => `<span><i style="background:${familyColor(r)}"></i>${esc(k ? (r.family_ja || r.family_sci) : '科なし')}</span>`).join('')}</div><p class="muted">色は設定画面で変えられます</p>`;
}

function pinIcon(r, dx) {
  const st = S.settings;
  const color = st.pinColor === 'family' ? familyColor(r) : (r.record_type === '観察' ? 'var(--obs)' : 'var(--acc)');
  return L.divIcon({ className: '', html: `<div class="pin ${r.geo_pending ? 'pending' : ''}" style="background:${color}"></div>`, iconSize: [22, 22], iconAnchor: [3 - dx, 22], popupAnchor: [8 + dx, -20] });
}

function renderMarkers() {
  S.layer.clearLayers();
  const st = S.settings;
  const fb = $('#filterBar');
  if (S.filter) { fb.hidden = false; $('span', fb).textContent = `${S.filter.label}（${S.filter.ids.size}件）を表示中`; }
  else fb.hidden = true;
  const PL = st.pinLayers || { rec: true, lit: true, place: true };
  if (PL.rec || S.filter) {
    // 同じ座標のピンは横に並べる
    const groups = new Map();
    for (const r of live()) {
      if (r.lat == null || r.lon == null) continue;
      if (S.filter && !S.filter.ids.has(r.id)) continue;
      const k = `${r.lat.toFixed(6)},${r.lon.toFixed(6)}`;
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(r);
    }
    for (const list of groups.values()) {
      list.forEach((r, i) => {
        const mk = L.marker([r.lat, r.lon], { icon: pinIcon(r, i * 16), title: recTitle(r) }).addTo(S.layer);
        mk.bindPopup(() => popupHtml(r), { maxWidth: 300 });
        mk.on('popupopen', async e => {
          const el = e.popup.getElement();
          const u = await thumbUrl(r);
          if (u) { const ni = $('.noimg', el); if (ni) ni.outerHTML = `<img src="${u}" alt="">`; }
          $('[data-open]', el).onclick = () => openRecord(S.records.find(x => x.id === r.id), false);
          $('[data-nav]', el).onclick = () => startNav({ lat: r.lat, lon: r.lon, name: recTitle(r) });
        });
      });
    }
  }
  // 文献記録（四角いピン）
  if (PL.lit || (S.filter && S.filter.lit)) {
    const groups = new Map();
    for (const e of S.lit) {
      if (e.lat == null || e.lon == null) continue;
      if (S.filter && !S.filter.ids.has(e.id)) continue;
      const k = `${e.lat.toFixed(5)},${e.lon.toFixed(5)}`;
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(e);
    }
    for (const list of groups.values()) list.forEach((e, i) => {
      const mk = L.marker([e.lat, e.lon], { icon: litIcon(e, i * 16), title: '文献：' + (e.name_ja || e.name_sci), zIndexOffset: -100 }).addTo(S.layer);
      mk.bindPopup(() => litPopup(e), { maxWidth: 300 });
      mk.on('popupopen', ev => bindLitPopup(ev.popup.getElement(), e));
    });
  }
  if (PL.place && !S.filter) {
    for (const p of S.places) {
      const icon = L.divIcon({ className: '', html: '<div class="star">★</div>', iconSize: [26, 26], iconAnchor: [13, 13], popupAnchor: [0, -12] });
      const mk = L.marker([p.lat, p.lon], { icon, title: p.name }).addTo(S.layer);
      mk.bindPopup(() => `<div><b>☆ ${esc(p.name || '候補地')}</b><div class="coord">${esc(coordText(p.lat, p.lon))}</div>${p.memo ? `<div style="white-space:pre-wrap">${esc(p.memo)}</div>` : ''}
        <div class="row" style="margin-top:6px"><button type="button" class="btn sm" data-edit>編集</button><button type="button" class="btn sm" data-nav>案内</button><button type="button" class="btn sm pri" data-plan>予定を作る</button></div></div>`, { maxWidth: 280 });
      mk.on('popupopen', e => {
        const el = e.popup.getElement();
        $('[data-edit]', el).onclick = () => openPlace(p);
        $('[data-nav]', el).onclick = () => startNav({ lat: p.lat, lon: p.lon, name: '☆ ' + (p.name || '候補地') });
        $('[data-plan]', el).onclick = () => { S.map.closePopup(); openPlan({ name: p.name, lat: p.lat, lon: p.lon, place_id: p.id, memo: '' }, true); };
      });
    }
  }
}
function popupHtml(r) {
  return `<div class="pop"><div class="noimg"></div><div><b>${esc(recTitle(r))}</b>${r.name_sci ? `<i>${esc(r.name_sci)}</i>` : ''}
  <div>${esc(romanDate(r.date))}　${esc(r.record_type)}</div><div>${esc(r.locality || '')}</div>
  ${(() => { const n = (r.name_ja || r.name_sci) ? litOfSpecies(r).length : 0; return n ? `<div class="muted" style="font-size:13px">文献記録：この種 ${n}件</div>` : ''; })()}
  <div class="coord">${esc(coordText(r.lat, r.lon))} ${esc(fmtAcc(r.gps_accuracy_m))}</div>
  <div class="row" style="gap:6px;margin-top:4px"><button type="button" class="btn sm" data-open>開く</button><button type="button" class="btn sm" data-nav>案内</button></div></div></div>`;
}

// 検索結果などを地図に絞って表示
function focusRecords(list, label) {
  S.filter = { ids: new Set(list.map(r => r.id)), label, lit: list.some(r => r.id && r.id[0] === 'L' && S.lit.includes(r)) };
  show('map');
  renderMarkers();
  const pts = list.filter(r => r.lat != null).map(r => [r.lat, r.lon]);
  if (pts.length) setTimeout(() => S.map.fitBounds(pts, { padding: [40, 40], maxZoom: 15 }), 50);
}

// 候補地の編集
function openPlace(p) {
  const isNew = !p.id;
  const w = { id: p.id || db.newId('C'), name: p.name || '', memo: p.memo || '', lat: p.lat, lon: p.lon, created_at: p.created_at || stamp() };
  S.map.closePopup();
  const sh = $('#sheet');
  sh.innerHTML = `<header class="sh-head"><button type="button" id="c-close" aria-label="閉じる">✕</button><h2>${isNew ? '候補地を保存' : '候補地の編集'}</h2><button type="button" class="save" id="c-save">保存</button></header>
  <div class="sh-body">
    <p class="note">まだ行っていない「行ってみたい場所」を☆のピンで保存します。</p>
    <label class="f" for="c-name">名前</label><input type="text" id="c-name" value="${esc(w.name)}" placeholder="例：〇〇林道の奥">
    ${coordInputs('c')}
    <label class="f" for="c-memo">メモ</label><textarea id="c-memo" placeholder="行きたい理由、季節、アクセスなど">${esc(w.memo)}</textarea>
    <div class="sh-foot"><button type="button" class="btn pri" id="c-plan">この場所で予定を作る</button>${isNew ? '' : '<button type="button" class="btn dng" id="c-del">削除</button>'}</div>
  </div>`;
  sh.hidden = false;
  bindCoord('c', sh); $('#c-lat').value = w.lat ?? ''; $('#c-lon').value = w.lon ?? '';
  const close = () => { sh.hidden = true; sh.innerHTML = ''; };
  const num = v => v === '' ? NaN : +v;
  const read = () => { w.name = $('#c-name').value.trim(); w.memo = $('#c-memo').value; w.lat = num($('#c-lat').value); w.lon = num($('#c-lon').value); };
  const save = async () => {
    const ce = coordError(sh); if (ce) { toast(ce); return false; }
    read();
    if (!Number.isFinite(w.lat) || !Number.isFinite(w.lon)) { toast('緯度と経度を入れてください'); return false; }
    w.updated_at = stamp();
    await db.put('places', w);
    const i = S.places.findIndex(x => x.id === w.id); if (i >= 0) S.places[i] = { ...w }; else S.places.push({ ...w });
    renderMarkers(); return true;
  };
  $('#c-close').onclick = close;
  $('#c-save').onclick = async () => { if (await save()) { close(); toast('候補地を保存しました'); } };
  $('#c-plan').onclick = async () => { if (await save()) { close(); openPlan({ name: w.name, lat: w.lat, lon: w.lon, place_id: w.id, memo: '' }, true); } };
  if (!isNew) $('#c-del').onclick = async () => {
    const v = await ask('候補地を削除しますか？', `<p>${esc(w.name || '候補地')}</p>`, [{ label: 'やめる', value: false }, { label: '削除', value: true, cls: 'dng' }]);
    if (!v) return;
    await db.del('places', w.id); S.places = S.places.filter(x => x.id !== w.id); close(); renderMarkers();
  };
}

// ---------- GPS ----------
function startGps() {
  if (!navigator.geolocation) { $('#hud-coord').textContent = 'この端末では位置情報が使えません'; return; }
  navigator.geolocation.watchPosition(p => {
    const { latitude: lat, longitude: lon, accuracy: acc } = p.coords;
    S.pos = { lat, lon, acc, t: Date.now() };
    $('#hud-coord').textContent = coordText(lat, lon);
    const bad = acc > S.settings.gpsWarn;
    const h = $('#hud-acc'); h.textContent = `GPSの精度 ${fmtAcc(acc)}${bad ? '（誤差が大きい）' : ''}`; h.classList.toggle('bad', bad);
    if (!S.me) {
      S.meAcc = L.circle([lat, lon], { radius: acc, weight: 1, color: '#2a7de1', fillOpacity: .08, interactive: false }).addTo(S.map);
      S.me = L.marker([lat, lon], { icon: L.divIcon({ className: '', html: meHtml, iconSize: [40, 40], iconAnchor: [20, 20] }), interactive: false, zIndexOffset: 1000 }).addTo(S.map);
      drawMe();
      if (!localStorage.getItem('view')) S.map.setView([lat, lon], 15);
    } else { S.me.setLatLng([lat, lon]); S.meAcc.setLatLng([lat, lon]).setRadius(acc); }
    drawNav();
    if (S.waiting && acc <= S.settings.gpsWarn) { const w = S.waiting; S.waiting = null; $('#toast').hidden = true; w(); }
  }, err => {
    $('#hud-coord').textContent = err.code === 1 ? '位置情報の使用が許可されていません' : '現在地を取得中…';
  }, { enableHighAccuracy: true, maximumAge: 5000, timeout: 30000 });
}

async function recordHere() {
  const go = () => openRecord(newRecord({ lat: +S.pos.lat.toFixed(6), lon: +S.pos.lon.toFixed(6), gps_accuracy_m: Math.round(S.pos.acc) }), true);
  if (!S.pos) {
    const c = S.map.getCenter();
    const v = await ask('現在地をまだ取得できていません', '<p>空の見える場所でしばらく待つと取得できます。地図の中心に記録することもできます（地図を長押しすると、その地点に記録できます）。</p>',
      [{ label: 'やめる', value: 0 }, { label: '地図の中心に記録', value: 1, cls: 'pri' }]);
    if (v) openRecord(newRecord({ lat: +c.lat.toFixed(6), lon: +c.lng.toFixed(6), gps_accuracy_m: null }), true);
    return;
  }
  if (S.pos.acc > S.settings.gpsWarn) {
    const v = await ask(`GPSの誤差が大きいです（${fmtAcc(S.pos.acc)}）`, `<p>基準は±${S.settings.gpsWarn}mです。森の中や谷では誤差が大きくなります。</p>`,
      [{ label: '精度が良くなるまで待つ', value: 'wait' }, { label: 'このまま記録する', value: 'go', cls: 'pri' }]);
    if (v === 'go') go();
    else if (v === 'wait') {
      S.waiting = go;
      toast(`精度が±${S.settings.gpsWarn}m以内になったら記録画面を開きます`, { label: 'やめる', fn: () => { S.waiting = null; } }, 0);
    }
    return;
  }
  go();
}

// ---------- 記録 ----------
function newRecord(over = {}) {
  const st = S.settings, d = new Date();
  return {
    id: db.newId('R'), record_type: '採集', date: today(d), time: nowTime(d), recorder: st.recorders[0] || '',
    name_ja: '', name_sci: '', order_ja: '', order_sci: '', family_ja: '', family_sci: '', subfamily_ja: '', subfamily_sci: '',
    unidentified: false, no_ja: false, sex: '', count: 1, label_count: 1, specimen_nos: [], identifier: st.recorders[0] || '', id_year: String(d.getFullYear()),
    lat: null, lon: null, gps_accuracy_m: null, elevation_m: null, prefecture: '', city: '', locality: '', locality_auto: false, geo_hint: '',
    method: '', method_other: '', trap_set_date: '', trap_collect_date: '', trap_due_date: '', notes: '', label_printed_data: false, label_printed_id: false,
    photos: [], photo_main: 0, place_manual: false, elev_manual: false, geo_pending: true,
    created_at: stamp(d), updated_at: stamp(d), deleted_at: null, _dateAuto: true, ...over,
  };
}
// この場所で続けて記録
function continueFrom(r) {
  const keep = ['record_type', 'date', 'recorder', 'identifier', 'id_year', 'lat', 'lon', 'gps_accuracy_m', 'elevation_m', 'prefecture', 'city', 'locality', 'locality_auto', 'geo_hint',
    'method', 'method_other', 'trap_set_date', 'trap_collect_date', 'trap_due_date', 'place_manual', 'elev_manual', 'geo_pending'];
  const o = {}; keep.forEach(k => { o[k] = r[k]; });
  openRecord(newRecord({ ...o, _dateAuto: false }), true);
}

// 種名の候補（過去の記録から）
function taxaIndex() {
  const m = new Map();
  for (const e of S.species) m.set('reg:' + e.id, { ...e, _reg: true, updated_at: '9999' });
  for (const r of live()) {
    if (!r.name_ja && !r.name_sci) continue;
    if (S.species.some(e => (e.name_sci && e.name_sci === r.name_sci) || (!e.name_sci && e.name_ja && e.name_ja === r.name_ja))) continue;
    const k = (r.name_sci || '') + '|' + (r.name_ja || '');
    const prev = m.get(k);
    if (!prev || r.updated_at > prev.updated_at) m.set(k, r);
  }
  return [...m.values()];
}
function pairIndex(ja, sci) {
  const m = new Map();
  for (const r of live()) if (r[ja] || r[sci]) m.set(r[ja] + '|' + r[sci], [r[ja], r[sci]]);
  return [...m.values()];
}

function attachSuggest(input, items) {
  const box = document.createElement('div'); box.className = 'sg-list'; box.hidden = true;
  input.parentElement.classList.add('sg'); input.parentElement.appendChild(box);
  const show = () => {
    // 自動で入った欄（打っている欄ではない）では候補を出さない
    if (document.activeElement !== input) { box.hidden = true; return; }
    const list = items(input.value.trim()).slice(0, 8);
    if (!list.length) { box.hidden = true; return; }
    box.innerHTML = list.map((it, i) => `<button type="button" data-i="${i}">${it.html}</button>`).join('');
    box.hidden = false;
    $$('button', box).forEach(b => b.onmousedown = b.ontouchstart = ev => { ev.preventDefault(); list[+b.dataset.i].apply(); box.hidden = true; });
  };
  input.addEventListener('input', show);
  input.addEventListener('focus', show);
  input.addEventListener('blur', () => setTimeout(() => { box.hidden = true; }, 150));
}

const W = {}; // 編集中の記録
async function openRecord(rec, isNew) {
  Object.keys(W).forEach(k => delete W[k]);
  Object.assign(W, structuredClone({ ...rec, _marker: undefined }));
  W._isNew = isNew; W._orig = { lat: rec.lat, lon: rec.lon };
  W._photos = [];
  for (const p of rec.photos || []) {
    const ph = await db.get('photos', p.id);
    W._photos.push({ id: p.id, hq: p.hq, url: ph ? URL.createObjectURL(ph.thumb || ph.blob) : '', saved: true });
  }
  const st = S.settings;
  const opt = (list, v) => [...new Set([...list, v].filter(Boolean))].map(x => `<option ${x === v ? 'selected' : ''}>${esc(x)}</option>`).join('');
  const sh = $('#sheet');
  sh.innerHTML = `
  <header class="sh-head"><button type="button" id="f-close" aria-label="閉じる">✕</button><h2>${isNew ? '新しい記録' : '記録の編集'}</h2><button type="button" class="save" id="f-save">保存</button></header>
  <div class="sh-body">
    <div class="seg" id="f-type" role="group" aria-label="記録の種類">
      <button type="button" data-v="採集">採集</button><button type="button" data-v="観察">観察</button>
    </div>
    <div class="grid2">
      <div><label class="f" for="f-date">日付</label><input type="date" id="f-date"></div>
      <div><label class="f" for="f-time">時刻</label><input type="time" id="f-time"></div>
    </div>
    <div class="note" id="f-datenote"></div>
    <label class="f" for="f-recorder">採集者・観察者</label><select id="f-recorder">${opt(st.recorders, W.recorder)}</select>

    <h3>種名</h3>
    <div class="flags" role="group" aria-label="種名の状態"><button type="button" class="chip" id="f-noja" aria-pressed="false">和名なし</button><button type="button" class="chip" id="f-unid" aria-pressed="false">未同定</button></div>
    <div><label class="f" for="f-name_ja">和名</label><input type="text" id="f-name_ja" autocomplete="off" placeholder="打ち始めると過去の記録から候補が出ます"></div>
    ${sciInputs('f')}
    <details id="f-taxa"><summary>分類（目・科・亜科）</summary>
      <div class="grid2">
        <div><label class="f" for="f-order_ja">目（和名）</label><input type="text" id="f-order_ja" autocomplete="off"></div>
        <div><label class="f" for="f-order_sci">目（学名）</label><input type="text" id="f-order_sci" autocomplete="off" autocapitalize="off" spellcheck="false"></div>
        <div><label class="f" for="f-family_ja">科（和名）</label><input type="text" id="f-family_ja" autocomplete="off"></div>
        <div><label class="f" for="f-family_sci">科（学名）</label><input type="text" id="f-family_sci" autocomplete="off" autocapitalize="off" spellcheck="false"></div>
        <div><label class="f" for="f-subfamily_ja">亜科（和名）</label><input type="text" id="f-subfamily_ja" autocomplete="off"></div>
        <div><label class="f" for="f-subfamily_sci">亜科（学名）</label><input type="text" id="f-subfamily_sci" autocomplete="off" autocapitalize="off" spellcheck="false"></div>
      </div>
      <div style="height:12px"></div>
    </details>

    <h3>個体と同定</h3>
    <label class="f">雌雄</label>
    <div class="seg" id="f-sex" role="group" aria-label="雌雄"><button type="button" data-v="♂">♂</button><button type="button" data-v="♀">♀</button><button type="button" data-v="不明">不明</button></div>
    <div class="grid2">
      <div><label class="f" for="f-count">個体数</label><div class="stepper"><button type="button" data-step="count:-1" aria-label="減らす">−</button><input type="number" id="f-count" min="1" inputmode="numeric"><button type="button" data-step="count:1" aria-label="増やす">＋</button></div></div>
      <div id="f-lc-wrap"><label class="f" for="f-label_count">ラベルの枚数</label><div class="stepper"><button type="button" data-step="label_count:-1" aria-label="減らす">−</button><input type="number" id="f-label_count" min="1" inputmode="numeric"><button type="button" data-step="label_count:1" aria-label="増やす">＋</button></div></div>
    </div>
    <div class="note" id="f-nos"></div>
    <div class="grid2">
      <div><label class="f" for="f-identifier">同定者</label><select id="f-identifier"><option value=""></option>${opt(st.recorders, W.identifier)}</select></div>
      <div><label class="f" for="f-id_year">同定した年</label><input type="number" id="f-id_year" inputmode="numeric"></div>
    </div>

    <h3>場所</h3>
    <div class="grid2">
    </div>
    ${coordInputs('f')}
    <div class="row" style="margin-top:6px"><span class="note" id="f-acc" style="flex:1"></span><button type="button" class="btn sm" id="f-here">現在地にする</button><button type="button" class="btn sm" id="f-mappos">地図で位置を直す</button></div>
    <div class="grid3">
      <div><label class="f" for="f-elevation_m">標高（m）</label><input type="number" id="f-elevation_m" inputmode="numeric"></div>
      <div><label class="f" for="f-prefecture">都道府県</label><input type="text" id="f-prefecture"></div>
      <div><label class="f" for="f-city">市区町村</label><input type="text" id="f-city"></div>
    </div>
    <div class="note" id="f-geonote"></div>
    <div><label class="f" for="f-locality">地点名</label><input type="text" id="f-locality" autocomplete="off" placeholder="例：高尾山 6号路"></div>

    <h3>採集方法</h3>
    <div class="seg" id="f-method" role="group" aria-label="採集方法">${[...st.methods, 'その他'].map(m => `<button type="button" data-v="${esc(m)}">${esc(m)}</button>`).join('')}</div>
    <div id="f-other-wrap"><label class="f" for="f-method_other">その他の採集方法</label><input type="text" id="f-method_other"></div>
    <div id="f-trap-wrap" class="grid3">
      <div><label class="f" for="f-trap_set_date">設置日</label><input type="date" id="f-trap_set_date"></div>
      <div><label class="f" for="f-trap_collect_date">回収日</label><input type="date" id="f-trap_collect_date"></div>
      <div><label class="f" for="f-trap_due_date">回収予定日</label><input type="date" id="f-trap_due_date"></div>
    </div>

    <h3>写真 <span class="muted" id="f-phcount"></span></h3>
    <div class="note">1枚目は高画質、2枚目以降は縮小して保存します。保存前なら「画質」で切り替えられます。★を押した写真が、地図や一覧に出る代表写真になります。</div>
    <div class="photos" id="f-photos"></div>
    <input type="file" id="f-file" accept="image/*" multiple hidden>

    <h3>その他</h3>
    <label class="f" for="f-notes">メモ</label><textarea id="f-notes" placeholder="寄主植物、天気、環境など"></textarea>
    <div class="note" id="f-preview"></div>
    <div id="f-printed"><label class="chk"><input type="checkbox" id="f-pd"> データラベル印刷済み</label><label class="chk"><input type="checkbox" id="f-pi"> 同定ラベル印刷済み</label></div>

    <div class="sh-foot">
      <button type="button" class="btn pri" id="f-save2">保存</button>
      ${isNew ? '' : '<button type="button" class="btn" id="f-cont">この場所で続けて記録</button><button type="button" class="btn dng" id="f-del">ゴミ箱へ移動</button>'}
    </div>
  </div>`;
  sh.hidden = false;
  $('.sh-body', sh).scrollTop = 0;

  bindSci('f', sh); bindCoord('f', sh); linkTaxa('f', sh);
  const fields = ['date', 'time', 'recorder', 'name_ja', 'name_sci', 'order_ja', 'order_sci', 'family_ja', 'family_sci', 'subfamily_ja', 'subfamily_sci',
    'count', 'label_count', 'identifier', 'id_year', 'lat', 'lon', 'elevation_m', 'prefecture', 'city', 'locality', 'method_other',
    'trap_set_date', 'trap_collect_date', 'trap_due_date', 'notes'];
  const setVal = (force) => {
    fields.forEach(k => { const el = $('#f-' + k); if (el && (force || document.activeElement !== el)) el.value = W[k] ?? ''; });
    $('#f-unid').setAttribute('aria-pressed', !!W.unidentified);
    $('#f-noja').setAttribute('aria-pressed', !!W.no_ja);
    $('#f-pd').checked = !!W.label_printed_data; $('#f-pi').checked = !!W.label_printed_id;
    segSet('#f-type', W.record_type); segSet('#f-sex', W.sex);
    const mv = W.method && !st.methods.includes(W.method) && W.method !== 'その他' ? 'その他' : W.method;
    if (mv === 'その他' && W.method !== 'その他' && W.method) { W.method_other = W.method_other || W.method; W.method = 'その他'; }
    segSet('#f-method', W.method);
    refresh();
  };
  const refresh = () => {
    $('#f-other-wrap').hidden = W.method !== 'その他';
    $('#f-trap-wrap').hidden = !TRAP_METHODS.includes(W.method);
    $('#f-lc-wrap').style.visibility = W.record_type === '採集' ? 'visible' : 'hidden';
    $('#f-printed').hidden = W.record_type !== '採集';
    const nj = $('#f-name_ja'); nj.disabled = !!W.no_ja; nj.placeholder = W.no_ja ? '和名なし' : '打ち始めると過去の記録から候補が出ます';
    $('#f-acc').textContent = W.gps_accuracy_m != null ? `GPSの精度 ${fmtAcc(W.gps_accuracy_m)}` : 'GPSの精度：なし（地図や手入力で決めた座標）';
    $('#f-acc').classList.toggle('bad', W.gps_accuracy_m != null && W.gps_accuracy_m > st.gpsWarn);
    $('#f-geonote').textContent = W.geo_pending ? (navigator.onLine ? '保存すると、標高と地名を国土地理院のデータから自動で入れます' : '電波が入ったら、標高と地名を自動で入れます') : '';
    const nos = W.specimen_nos || [];
    $('#f-nos').textContent = W.record_type === '採集' ? (nos.length ? `個体番号：${nos[0]}${nos.length > 1 ? `〜${nos[nos.length - 1]}` : ''}（ラベルの枚数に合わせて保存時に振ります）` : `個体番号：保存時に ${specimenNo(st.nextSpecimen)} から振ります`) : '';
    const dl = labelDate(W);
    $('#f-preview').textContent = W.record_type === '採集' ? `ラベルの日付：${dl}` : '';
    $('#f-phcount').textContent = `（${W._photos.length}/${MAX_PHOTOS}）`;
    $('#f-datenote').textContent = W.method === '灯火' && W._isNew ? '灯火で0時〜6時に記録したときは、始めた日（前日）の日付にしています' : '';
    renderPhotos();
  };
  function segSet(sel, v) { $$(sel + ' button').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === v)); }

  // 入力の受け取り
  fields.forEach(k => {
    const el = $('#f-' + k); if (!el) return;
    el.addEventListener('input', () => {
      let v = el.value;
      if (['count', 'label_count', 'elevation_m'].includes(k)) v = v === '' ? null : Number(v);
      if (['lat', 'lon'].includes(k)) v = v === '' ? null : Number(v);
      if (k === 'count' && W.label_count === W.count) W.label_count = v; // ラベル枚数は個体数に合わせる
      W[k] = v;
      if (k === 'date') W._dateAuto = false;
      if (k === 'prefecture' || k === 'city') { W.place_manual = !!(W.prefecture || W.city); if (!W.place_manual) W.geo_pending = true; }
      if (k === 'elevation_m') { W.elev_manual = v != null; if (v == null) W.geo_pending = true; }
      if (k === 'lat' || k === 'lon') { W.gps_accuracy_m = null; W.geo_pending = true; }
      if (k === 'locality') W.locality_auto = false;
      if (k === 'count') $('#f-label_count').value = W.label_count ?? '';
      refresh();
    });
  });
  $('#f-unid').onclick = () => { W.unidentified = !W.unidentified; setVal(true); };
  $('#f-noja').onclick = () => { W.no_ja = !W.no_ja; if (W.no_ja) W.name_ja = ''; setVal(true); };
  // 地図で位置を直す：入力画面をいったん隠してカーソルで選ぶ
  $('#f-mappos').onclick = () => {
    sh.hidden = true;
    const at = W.lat != null && W.lon != null ? { lat: W.lat, lon: W.lon, zoom: Math.max(S.map.getZoom(), 17) } : null;
    startCursor({
      title: '十字を正しい位置に合わせてください', at,
      onCancel: () => { sh.hidden = false; },
      actions: [{ label: 'この位置にする', cls: 'pri', fn: p => {
        sh.hidden = false;
        W.lat = p.lat; W.lon = p.lon; W.gps_accuracy_m = null; W.geo_pending = true;
        if (!W.place_manual) { W.prefecture = ''; W.city = ''; }
        if (!W.elev_manual) W.elevation_m = null;
        setVal(true);
      } }],
    });
  };
  $('#f-pd').onchange = e => { W.label_printed_data = e.target.checked; };
  $('#f-pi').onchange = e => { W.label_printed_id = e.target.checked; };
  $$('#f-type button').forEach(b => b.onclick = () => { W.record_type = b.dataset.v; segSet('#f-type', W.record_type); refresh(); });
  $$('#f-sex button').forEach(b => b.onclick = () => { W.sex = W.sex === b.dataset.v ? '' : b.dataset.v; segSet('#f-sex', W.sex); });
  $$('#f-method button').forEach(b => b.onclick = () => {
    W.method = W.method === b.dataset.v ? '' : b.dataset.v; segSet('#f-method', W.method);
    if (W._isNew && W._dateAuto) { W.date = defaultRecordDate(W.method, new Date()); $('#f-date').value = W.date; }
    refresh();
  });
  $$('[data-step]').forEach(b => b.onclick = () => {
    const [k, d] = b.dataset.step.split(':');
    const v = Math.max(1, (Number(W[k]) || 1) + Number(d));
    if (k === 'count' && W.label_count === W.count) { W.label_count = v; $('#f-label_count').value = v; }
    W[k] = v; $('#f-' + k).value = v; refresh();
  });
  $('#f-here').onclick = () => {
    if (!S.pos) return toast('現在地をまだ取得できていません');
    W.lat = +S.pos.lat.toFixed(6); W.lon = +S.pos.lon.toFixed(6); W.gps_accuracy_m = Math.round(S.pos.acc); W.geo_pending = true;
    $('#f-lat').value = W.lat; $('#f-lon').value = W.lon; refresh();
  };

  // 入力候補
  const fill = o => { Object.assign(W, o); setVal(true); };
  const taxa = taxaIndex();
  // 和名がない種（no_ja）も学名の候補に出す
  const taxaItems = q => {
    const ql = q.toLowerCase();
    return taxa.filter(r => !q || (r.name_ja || '').includes(q) || (r.name_sci || '').toLowerCase().includes(ql)).map(r => ({
      html: `${esc(r.name_ja || (r.no_ja ? '和名なし' : '—'))} <i>${esc(r.name_sci)}</i>${r._reg && !live().some(x => (x.name_sci && x.name_sci === r.name_sci) || (x.name_ja && x.name_ja === r.name_ja)) ? ' <span class="tag">未記録</span>' : ''}<small>${esc([r.order_ja, r.family_ja, r.subfamily_ja].filter(Boolean).join(' / '))}</small>`,
      apply: () => fill({ name_ja: r.name_ja, no_ja: !!r.no_ja, name_sci: r.name_sci, order_ja: r.order_ja, order_sci: r.order_sci, family_ja: r.family_ja, family_sci: r.family_sci, subfamily_ja: r.subfamily_ja, subfamily_sci: r.subfamily_sci }),
    }));
  };
  attachSuggest($('#f-name_ja'), q => q ? taxaItems(q) : []);
  attachSuggest($('#f-genus'), q => q ? taxaItems(q) : []);
  const pairItems = (list, kj, ks) => q => {
    const ql = q.toLowerCase();
    return list.filter(([a, b]) => !q || (a || '').includes(q) || (b || '').toLowerCase().includes(ql))
      .map(([a, b]) => ({ html: `${esc(a || '—')} <small>${esc(b || '')}</small>`, apply: () => fill({ [kj]: a, [ks]: b }) }));
  };
  const orders = [...ORDERS];
  pairIndex('order_ja', 'order_sci').forEach(p => { if (!orders.some(o => o[0] === p[0] && o[1] === p[1])) orders.push(p); });
  attachSuggest($('#f-order_ja'), pairItems(orders, 'order_ja', 'order_sci'));
  attachSuggest($('#f-order_sci'), pairItems(orders, 'order_ja', 'order_sci'));
  const fams = pairIndex('family_ja', 'family_sci'), subs = pairIndex('subfamily_ja', 'subfamily_sci');
  attachSuggest($('#f-family_ja'), pairItems(fams, 'family_ja', 'family_sci'));
  attachSuggest($('#f-family_sci'), pairItems(fams, 'family_ja', 'family_sci'));
  attachSuggest($('#f-subfamily_ja'), pairItems(subs, 'subfamily_ja', 'subfamily_sci'));
  attachSuggest($('#f-subfamily_sci'), pairItems(subs, 'subfamily_ja', 'subfamily_sci'));
  attachSuggest($('#f-locality'), q => {
    const m = new Map();
    for (const r of live()) {
      if (!r.locality || r.id === W.id) continue;
      const d = W.lat != null && r.lat != null ? distance({ lat: W.lat, lon: W.lon }, r) : Infinity;
      if (!m.has(r.locality) || d < m.get(r.locality)) m.set(r.locality, d);
    }
    let list = [...m.entries()].sort((a, b) => a[1] - b[1]).map(([name, d]) => ({ name, d }));
    if (W.geo_hint && !m.has(W.geo_hint)) list.unshift({ name: W.geo_hint, hint: true });
    if (q) list = list.filter(x => x.name.includes(q));
    return list.map(x => ({
      html: `${esc(x.name)}<small>${x.hint ? '国土地理院の地名' : x.d < Infinity ? `ここから${x.d < 1000 ? Math.round(x.d) + 'm' : (x.d / 1000).toFixed(1) + 'km'}` : ''}</small>`,
      apply: () => fill({ locality: x.name }),
    }));
  });

  // 写真
  function renderPhotos() {
    const box = $('#f-photos');
    box.innerHTML = W._photos.map((p, i) => `<div class="ph">
      ${p.url ? `<img src="${p.url}" alt="写真${i + 1}">` : ''}
      ${i === (W.photo_main || 0) ? '<span class="main">代表</span>' : ''}<span class="q">${p.hq ? '高画質' : '縮小'}</span>
      <div class="bar"><button type="button" data-a="main" data-i="${i}" aria-label="代表にする">★</button>${p.saved ? '' : `<button type="button" data-a="hq" data-i="${i}" aria-label="画質を切り替える">画質</button>`}<button type="button" data-a="rm" data-i="${i}" aria-label="写真を外す">✕</button></div>
    </div>`).join('') + (W._photos.length < MAX_PHOTOS ? '<label class="addph" for="f-file">＋<br>写真を選ぶ</label>' : '');
    $$('button[data-a]', box).forEach(b => b.onclick = () => {
      const i = +b.dataset.i, p = W._photos[i];
      if (b.dataset.a === 'main') W.photo_main = i;
      if (b.dataset.a === 'hq') p.hq = !p.hq;
      if (b.dataset.a === 'rm') {
        W._photos.splice(i, 1);
        if ((W.photo_main || 0) >= W._photos.length) W.photo_main = 0;
        else if (i < (W.photo_main || 0)) W.photo_main--;
      }
      renderPhotos(); $('#f-phcount').textContent = `（${W._photos.length}/${MAX_PHOTOS}）`;
    });
  }
  $('#f-file').onchange = e => {
    const files = [...e.target.files].slice(0, MAX_PHOTOS - W._photos.length);
    if (e.target.files.length > files.length) toast(`写真は1つの記録に${MAX_PHOTOS}枚までです`);
    for (const f of files) W._photos.push({ file: f, hq: W._photos.length === 0, url: URL.createObjectURL(f), saved: false });
    e.target.value = '';
    refresh();
  };

  const close = () => { W._photos.forEach(p => p.url && URL.revokeObjectURL(p.url)); sh.hidden = true; sh.innerHTML = ''; };
  $('#f-close').onclick = async () => {
    const v = await ask('保存せずに閉じますか？', '<p>入力した内容は保存されません。</p>', [{ label: '戻る', value: false }, { label: '閉じる', value: true, cls: 'dng' }]);
    if (v) close();
  };
  const doSave = async () => {
    const ce = coordError(sh); if (ce) return toast(ce);
    const r = await saveRecord();
    if (!r) return;
    close();
    toast('保存しました' + firstMsg, { label: 'この場所で続けて記録', fn: () => continueFrom(r) }, 8000);
  };
  $('#f-save').onclick = doSave; $('#f-save2').onclick = doSave;
  if (!isNew) {
    $('#f-cont').onclick = async () => { const r = await saveRecord(); if (r) { close(); continueFrom(r); } };
    $('#f-del').onclick = async () => {
      const v = await ask('ゴミ箱へ移動しますか？', `<p>${TRASH_DAYS}日間はゴミ箱（設定画面）から元に戻せます。</p>`, [{ label: 'やめる', value: false }, { label: 'ゴミ箱へ移動', value: true, cls: 'dng' }]);
      if (!v) return;
      const r = S.records.find(x => x.id === W.id);
      r.deleted_at = stamp(); r.updated_at = stamp();
      await db.put('records', clean(r));
      close(); renderMarkers(); renderList();
      toast('ゴミ箱へ移動しました', { label: '元に戻す', fn: async () => { r.deleted_at = null; r.updated_at = stamp(); await db.put('records', clean(r)); renderMarkers(); renderList(); } });
    };
  }
  setVal();
}


let firstMsg = '';
async function saveRecord() {
  if (W.lat == null || W.lon == null || !Number.isFinite(W.lat) || !Number.isFinite(W.lon)) { toast('緯度と経度を入れてください'); return null; }
  if (!W.date) { toast('日付を入れてください'); return null; }
  W.count = Math.max(1, Number(W.count) || 1);
  W.label_count = Math.max(1, Number(W.label_count) || W.count);
  const btns = $$('#f-save, #f-save2'); btns.forEach(b => { b.disabled = true; });
  try {
    // 写真
    const keep = [];
    for (const p of W._photos) {
      if (p.saved) { keep.push({ id: p.id, hq: p.hq }); continue; }
      const ph = await makePhoto(p.file, p.hq, db.newId('P'));
      await db.put('photos', ph);
      keep.push({ id: ph.id, hq: ph.hq });
    }
    const old = S.records.find(x => x.id === W.id);
    // 未同定の記録に学名が入ったら、未同定の印を外す
    let autoId = false;
    if (old && old.unidentified && !old.name_sci && W.unidentified && W.name_sci) { W.unidentified = false; autoId = true; }
    const removed = (old ? old.photos : []).filter(p => !keep.some(k => k.id === p.id)).map(p => p.id);
    if (removed.length) await db.delMany('photos', removed);
    W.photos = keep;
    // 個体番号（採集のみ。ラベルの枚数ぶん）
    if (W.record_type === '採集') {
      const nos = W.specimen_nos || [];
      while (nos.length < W.label_count) nos.push(specimenNo(S.settings.nextSpecimen++));
      nos.length = W.label_count;
      W.specimen_nos = nos;
      await saveSettings();
    }
    if (W._orig && (W._orig.lat !== W.lat || W._orig.lon !== W.lon)) W.geo_pending = true;
    // 登録した種と同期（空の分類を埋める）。その種の初めての記録なら知らせる
    const firstReg = (() => {
      const e = applyReg(W);
      if (!e) return null;
      const same = live().some(x => x.id !== W.id && ((e.name_sci && x.name_sci === e.name_sci) || (e.name_ja && x.name_ja === e.name_ja)));
      return same ? null : e;
    })();
    W.updated_at = stamp();
    const rec = clean(W);
    await db.put('records', rec);
    const i = S.records.findIndex(x => x.id === rec.id);
    if (i >= 0) S.records[i] = rec; else S.records.push(rec);
    renderMarkers(); renderList();
    if (autoId) setTimeout(() => toast('学名が入ったので、未同定の印を外しました'), 9000);
    firstMsg = firstReg && !old ? `。初めての記録です（登録した「${firstReg.name_ja || firstReg.name_sci}」の分類を入れました）` : '';
    askPersist();
    if (rec.geo_pending) syncGeo();
    return rec;
  } catch (e) {
    console.error(e); toast('保存できませんでした：' + e.message); return null;
  } finally { btns.forEach(b => { b.disabled = false; }); }
}

async function saveRecordObj(r) {
  r.updated_at = stamp();
  const rec = clean(r);
  await db.put('records', rec);
  const i = S.records.findIndex(x => x.id === rec.id);
  if (i >= 0) S.records[i] = rec; else S.records.push(rec);
  renderMarkers(); renderList();
  return rec;
}

async function askPersist() {
  if (S.settings.persistAsked || !navigator.storage || !navigator.storage.persist) return;
  S.settings.persistAsked = true; await saveSettings();
  try { await navigator.storage.persist(); } catch {}
}

// 電波があるとき、地名と標高を埋める
let syncing = false;
async function syncGeo() {
  if (syncing || !navigator.onLine) return;
  syncing = true;
  try {
    const ck = r => `${r.lat},${r.lon}`;
    // 座標があって地名が空の記録も、地名を入れる（同じ座標で調べ済みなら繰り返さない）
    const needs = r => r.lat != null && r.lon != null && (r.geo_pending || (!r.prefecture && !r.city && r.geo_checked !== ck(r)));
    for (const r of S.records.filter(x => !x.deleted_at && needs(x))) {
      try { await fillRecord(r); r.updated_at = stamp(); await db.put('records', clean(r)); } catch { return; }
    }
    for (const e of S.lit.filter(x => x.lat != null && x.lon != null && !x.prefecture && !x.city && x.geo_checked !== ck(x))) {
      try {
        const g = await reverseGeocode(e.lat, e.lon);
        if (g) { e.prefecture = g.prefecture; e.city = g.city; }
        e.geo_checked = ck(e); e.updated_at = stamp(); await db.put('lit', { ...e });
      } catch { return; }
    }
  } finally { syncing = false; }
  renderMarkers(); renderList();
}

// ---------- 不要なデータの掃除 ----------
async function cleanup() {
  try {
    // 入力画面が開いているあいだ（写真を保存している途中かもしれない）はやめておく
    if (!$('#sheet').hidden || importing) return setTimeout(cleanup, 60000);
    const all = await db.keys('photos');
    const used = new Set(S.records.flatMap(r => (r.photos || []).map(p => p.id)));
    const orphan = all.filter(k => !used.has(k));
    if (orphan.length) await db.delMany('photos', orphan);
    const n = await pruneTiles(await db.getAreas(), S.settings.overviewSaved);
    if (orphan.length || n) console.info(`掃除：写真 ${orphan.length}枚、地図タイル ${n}枚を削除`);
  } catch (e) { console.warn(e); }
}

// ---------- ゴミ箱 ----------
async function purgeTrash() {
  const lim = Date.now() - TRASH_DAYS * 86400000;
  const old = S.records.filter(r => r.deleted_at && new Date(r.deleted_at.replace(' ', 'T')).getTime() < lim);
  for (const r of old) await hardDelete(r);
}
async function hardDelete(r) {
  await db.delMany('photos', (r.photos || []).map(p => p.id));
  await db.del('records', r.id);
  S.records = S.records.filter(x => x.id !== r.id);
}

// ---------- お知らせ ----------
function banners() {
  const box = $('#banners'); const out = [];
  const st = S.settings;
  if (!st.overviewSaved && navigator.onLine) out.push(`<div class="banner"><b>日本全体の大まかな地図を保存しますか？</b><div class="muted">電波がない場所でも、日本全体の地図が表示されます（約15MB）。</div><div class="row"><button type="button" class="btn sm pri" data-b="ov">保存する</button><button type="button" class="btn sm" data-b="later">あとで</button></div></div>`);
  const n = live().length;
  if (n) {
    const days = st.lastBackup ? Math.floor((Date.now() - new Date(st.lastBackup.replace(' ', 'T')).getTime()) / 86400000) : null;
    if (days == null || days >= st.backupDays) out.push(`<div class="banner"><b>${days == null ? 'まだバックアップをしていません' : `前回のバックアップから${days}日たちました`}</b><div class="muted">端末をなくしたり壊したりすると記録が消えます。zipを書き出して保管してください。</div><div class="row"><button type="button" class="btn sm pri" data-b="bk">書き出す</button><button type="button" class="btn sm" data-b="later">あとで</button></div></div>`);
  }
  box.innerHTML = out.join('');
  $$('[data-b]', box).forEach(b => b.onclick = async () => {
    if (b.dataset.b === 'ov') { b.closest('.banner').remove(); await saveOverview(); }
    if (b.dataset.b === 'bk') { await exportZip(); }
    if (b.dataset.b === 'later') b.closest('.banner').remove();
  });
}

// ---------- 地図の保存 ----------
async function saveOverview() {
  const urls = tilesFor(OVERVIEW.bbox, OVERVIEW.zmin, OVERVIEW.zmax);
  await runDownload(urls, '日本全体の地図');
  S.settings.overviewSaved = true; await saveSettings();
  renderSettings();
}
async function runDownload(urls, name) {
  const ctl = new AbortController();
  toast(`${name}を保存中… 0/${urls.length}`, { label: '中止', fn: () => ctl.abort() }, 0);
  const res = await download(urls, (d, t, b) => {
    const sp = $('#toast span'); if (sp) sp.textContent = `${name}を保存中… ${d}/${t}（${(b / 1048576).toFixed(1)}MB）`;
  }, ctl.signal);
  toast(ctl.signal.aborted ? '保存を中止しました' : `${name}を保存しました（${(res.bytes / 1048576).toFixed(1)}MB${res.failed ? `、${res.failed}枚失敗` : ''}）`);
  return res;
}
async function saveArea(name, bbox, zmax, type = 'std') {
  const urls = tilesFor(bbox, 9, zmax, type);
  if (urls.length > MAX_TILES) { toast(`範囲が広すぎます（${urls.length}枚）。範囲を狭めるか、細かさを下げてください`); return; }
  if (!navigator.onLine) { toast('電波がないため保存できません'); return; }
  const res = await runDownload(urls, name);
  const areas = await db.getAreas();
  const area = { id: db.newId('A'), name, type, bbox, zmin: 9, zmax, tiles: urls.length, bytes: res.bytes, date: today() };
  areas.push(area);
  await db.saveAreas(areas);
  renderSettings();
  return area;
}

// ---------- 画面の切り替え ----------
function initTabs() {
  $$('.tabs button').forEach(b => b.onclick = () => show(b.dataset.v));
  $$('#listSeg button').forEach(b => b.onclick = () => { S.listMode = b.dataset.m; renderList(); });
  $('#filterBar button').onclick = () => { S.filter = null; renderMarkers(); };
}
function show(v) {
  S.view = v;
  $$('.view').forEach(s => { s.hidden = s.id !== 'v-' + v; });
  $$('.tabs button').forEach(b => { if (b.dataset.v === v) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
  if (v === 'map') setTimeout(() => S.map.invalidateSize(), 0);
  if (v === 'out') renderOut();
  if (v === 'set') renderSettings();
  renderList();
}
// 一覧・種・予定の画面を、記録が変わったときに描き直す
function renderList() {
  if (S.view === 'list') {
    const lit = S.listMode === 'lit';
    $('#search').hidden = lit; $('#list').hidden = lit; $('#lit').hidden = !lit;
    $$('#listSeg button').forEach(b => b.setAttribute('aria-pressed', b.dataset.m === S.listMode));
    if (lit) renderLit(); else renderSearch();
  }
  if (S.view === 'sp') renderSpecies();
  if (S.view === 'cal') renderCalendar();
}

// ---------- 書き出し ----------
let fontCache = null;
async function labelLibs() {
  await loadScript('vendor/pdf-lib.min.js'); await loadScript('vendor/fontkit.umd.min.js');
  if (!fontCache) {
    const [jp, it] = await Promise.all(['fonts/NotoSansJP-Regular.woff2', 'fonts/NotoSerif-Italic.woff2'].map(u => fetch(u).then(r => r.arrayBuffer())));
    fontCache = { jp, it };
  }
  return { lib: { PDFLib: window.PDFLib, fontkit: window.fontkit }, fontBytes: fontCache };
}

function renderOut() {
  const st = S.settings;
  const col = live().filter(r => r.record_type === '採集').sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
  const years = [...new Set(col.map(r => (r.date || '').slice(0, 4)))].sort();
  $('#out').innerHTML = `
  <div class="card"><h2>標本ラベル（PDF）</h2>
    <p>採集の記録からA4のPDFを作ります。データラベルと同定ラベルは別々のPDFです。印刷するときは「実際のサイズ（100%）」を選んでください。</p>
    <label class="f">ラベルの種類</label>
    <div class="seg" id="o-kind"><button type="button" data-v="data" aria-pressed="true">データラベル</button><button type="button" data-v="id" aria-pressed="false">同定ラベル</button></div>
    <div class="grid2">
      <div><label class="f" for="o-preset">規格</label><select id="o-preset">${st.presets.map(p => `<option value="${esc(p.id)}" ${p.id === st.presetId ? 'selected' : ''}>${esc(p.name)}（${p.w}×${p.h}mm・${p.pt}pt）</option>`).join('')}</select></div>
      <div><label class="f" for="o-year">年</label><select id="o-year"><option value="">すべて</option>${years.map(y => `<option>${esc(y)}</option>`).join('')}</select></div>
    </div>
    <label class="chk"><input type="checkbox" id="o-unprinted" checked> まだ印刷していないものだけ</label>
    <label class="chk"><input type="checkbox" id="o-border" ${st.labelBorder ? 'checked' : ''}> 切り取り用の枠線を付ける</label>
    <div class="row" style="justify-content:space-between;margin-top:8px"><b id="o-sum"></b><span><button type="button" class="btn sm" id="o-all">すべて選ぶ</button> <button type="button" class="btn sm" id="o-none">すべて外す</button></span></div>
    <div id="o-recs" style="max-height:320px;overflow-y:auto;margin-top:6px"></div>
    <div class="row" style="margin-top:12px"><button type="button" class="btn pri" id="o-make">PDFを作る</button><span class="muted" id="o-msg"></span></div>
  </div>
  <div class="card"><h2>バックアップ（zip）</h2>
    <p>記録のCSV、写真、設定を1つのzipにまとめます。PCとの受け渡しにも使います。読み込むときは、同じ記録なら更新日時が新しいほうを残します。</p>
    <div class="row"><button type="button" class="btn pri" id="o-zip">zipを書き出す</button><label class="btn" for="o-zipin" style="display:inline-flex;align-items:center">zipを読み込む</label><input type="file" id="o-zipin" accept=".zip,application/zip" hidden></div>
    <p class="muted" style="margin-top:8px">前回のバックアップ：${esc(st.lastBackup || 'まだありません')}</p>
  </div>
  <div class="card"><h2>CSVだけ</h2>
    <p>Excelで開けるCSV（UTF-8）です。写真は入りません。</p>
    <div class="row"><button type="button" class="btn" id="o-csv">CSVを書き出す</button><label class="btn" for="o-csvin" style="display:inline-flex;align-items:center">CSVを読み込む</label><input type="file" id="o-csvin" accept=".csv,text/csv" hidden></div>
  </div>`;
  let kind = 'data';
  const pkey = () => kind === 'data' ? 'label_printed_data' : 'label_printed_id';
  const visible = () => { const y = $('#o-year').value, up = $('#o-unprinted').checked; return col.filter(r => (!y || (r.date || '').startsWith(y)) && (!up || !r[pkey()])); };
  let sel = new Set(col.map(r => r.id));
  const reset = () => { sel = new Set(visible().map(r => r.id)); draw(); };
  const draw = () => {
    const list = visible();
    $('#o-recs').innerHTML = list.length ? list.map(r => `<label class="item"><input type="checkbox" data-id="${esc(r.id)}" ${sel.has(r.id) ? 'checked' : ''} style="width:22px;height:22px"><span>${esc(romanDate(r.date))}　${esc(recTitle(r))}<br><small class="muted">${esc(r.locality || r.city || '')}　${r.label_count}枚${r[pkey()] ? '　印刷済み' : ''}</small></span></label>`).join('') : `<p class="muted">${col.length ? '当てはまる記録がありません' : '採集の記録がありません'}</p>`;
    $$('#o-recs input').forEach(c => c.onchange = () => { c.checked ? sel.add(c.dataset.id) : sel.delete(c.dataset.id); sum(); });
    sum();
  };
  const chosen = () => visible().filter(r => sel.has(r.id));
  const sum = () => { const c = chosen(); $('#o-sum').textContent = `${c.length}件・ラベル${c.reduce((a, r) => a + (Number(r.label_count) || 1), 0)}枚`; };
  $$('#o-kind button').forEach(b => b.onclick = () => { kind = b.dataset.v; $$('#o-kind button').forEach(x => x.setAttribute('aria-pressed', x === b)); reset(); });
  $('#o-year').onchange = reset;
  $('#o-unprinted').onchange = reset;
  $('#o-all').onclick = () => { visible().forEach(r => sel.add(r.id)); draw(); };
  $('#o-none').onclick = () => { sel.clear(); draw(); };
  $('#o-preset').onchange = e => { st.presetId = e.target.value; saveSettings(); };
  $('#o-border').onchange = e => { st.labelBorder = e.target.checked; saveSettings(); };
  $('#o-make').onclick = async () => {
    const recs = chosen();
    if (!recs.length) return toast('ラベルにする記録を選んでください');
    const missing = recs.filter(r => kind === 'data' ? !(r.prefecture || r.city) : !(r.name_ja || r.name_sci));
    if (missing.length) {
      const v = await ask('入っていない項目があります', `<p>${missing.length}件の記録で${kind === 'data' ? '都道府県・市区町村' : '種名'}が空です。このまま作りますか？</p>`, [{ label: 'やめる', value: false }, { label: 'このまま作る', value: true, cls: 'pri' }]);
      if (!v) return;
    }
    $('#o-make').disabled = true; $('#o-msg').textContent = '作成中…';
    try {
      const preset = st.presets.find(p => p.id === $('#o-preset').value) || st.presets[0];
      const { lib, fontBytes } = await labelLibs();
      const name = kind === 'data' ? 'データラベル' : '同定ラベル';
      const res = await makeLabelPdf({ lib, fontBytes, records: recs, kind, preset, border: st.labelBorder, title: name });
      saveBlob(new Blob([res.bytes], { type: 'application/pdf' }), `${kind === 'data' ? 'data-labels' : 'id-labels'}_${preset.w}x${preset.h}mm_${today().replace(/-/g, '')}.pdf`);
      $('#o-msg').textContent = `${res.count}枚・${res.pages}ページ${res.shrunk ? `（${res.shrunk}枚は収まるよう文字を小さくしました）` : ''}`;
      // 印刷済みの印を付ける
      const k = pkey(), before = recs.map(r => [r, r[k]]);
      for (const r of recs) { r[k] = true; r.updated_at = stamp(); await db.put('records', clean(r)); }
      toast(`${recs.length}件に「${name}印刷済み」の印を付けました`, { label: '元に戻す', fn: async () => {
        for (const [r, v] of before) { r[k] = v; r.updated_at = stamp(); await db.put('records', clean(r)); }
        if (S.view === 'out') renderOut();
      } }, 8000);
    } catch (e) { console.error(e); $('#o-msg').textContent = '作成できませんでした：' + e.message; }
    finally { $('#o-make').disabled = false; }
  };
  $('#o-zip').onclick = exportZip;
  $('#o-zipin').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) importZip(f); };
  $('#o-csv').onclick = () => saveBlob(new Blob([toCSV(S.records.map(clean))], { type: 'text/csv' }), `collect-log_${today().replace(/-/g, '')}.csv`);
  $('#o-csvin').onchange = async e => { const f = e.target.files[0]; e.target.value = ''; if (f) importRows(await f.text(), null); };
  draw();
}

async function exportZip() {
  await loadScript('vendor/jszip.min.js');
  toast('zipを作成中…', null, 0);
  const zip = new window.JSZip();
  const recs = S.records.map(clean);
  zip.file('records.csv', toCSV(recs));
  zip.file('plans.csv', plansToCSV(S.plans));
  zip.file('places.csv', placesToCSV(S.places));
  zip.file('species.csv', speciesToCSV(S.species));
  zip.file('lit.csv', litToCSV(S.lit));
  const s = { ...S.settings }; delete s.mode;
  zip.file('settings.json', JSON.stringify({ app: 'collect-log', version: 1, settings: s }, null, 1));
  for (const r of recs) {
    for (let i = 0; i < (r.photos || []).length; i++) {
      const ph = await db.get('photos', r.photos[i].id);
      if (ph) zip.file('photos/' + photoName(r.id, i), ph.blob);
    }
  }
  const blob = await zip.generateAsync({ type: 'blob', compression: 'STORE' });
  const d = new Date();
  saveBlob(blob, `collect-log_${today(d).replace(/-/g, '')}_${nowTime(d).replace(':', '')}.zip`);
  S.settings.lastBackup = stamp(); await saveSettings();
  toast(`zipを書き出しました（${(blob.size / 1048576).toFixed(1)}MB）`);
  banners();
  if (S.view === 'out') renderOut();
}

async function importZip(file) {
  await loadScript('vendor/jszip.min.js');
  try {
    const zip = await window.JSZip.loadAsync(file);
    const csv = zip.file('records.csv');
    if (!csv) return toast('このzipには records.csv がありません');
    const sj = zip.file('settings.json');
    if (sj) mergeSettings(JSON.parse(await sj.async('string')).settings || {});
    for (const [file, store] of [['plans.csv', 'plans'], ['places.csv', 'places'], ['species.csv', 'species'], ['lit.csv', 'lit']]) {
      const f = zip.file(file);
      if (f) await importSimple(await f.async('string'), store);
    }
    await importRows(await csv.async('string'), zip);
  } catch (e) { console.error(e); toast('読み込めませんでした：' + e.message); }
}

// 予定・候補地の読み込み（同じものは更新日時が新しいほうを残す）
async function importSimple(text, store) {
  const list = S[store];
  for (const o of csvToObjects(text, store)) {
    const cur = list.find(x => x.id === o.id);
    if (cur && (cur.updated_at || '') >= (o.updated_at || '')) continue;
    await db.put(store, o);
    if (cur) Object.assign(cur, o); else list.push(o);
  }
}

function mergeSettings(s) {
  const st = S.settings;
  const union = (a, b) => [...new Set([...(a || []), ...(b || [])])];
  st.recorders = union(st.recorders, s.recorders);
  st.methods = union(st.methods, s.methods);
  for (const p of s.presets || []) if (!st.presets.some(x => x.id === p.id)) st.presets.push(p);
  st.nextSpecimen = Math.max(st.nextSpecimen, Number(s.nextSpecimen) || 0);
  st.familyColors = { ...(s.familyColors || {}), ...st.familyColors };
  saveSettings();
}

let importing = 0;
async function importRows(text, zip) {
  importing++;
  try { return await importRowsInner(text, zip); } finally { importing--; }
}
async function importRowsInner(text, zip) {
  const rows = parseCSV(text);
  if (rows.length < 2) return toast('読み込める記録がありません');
  const head = rows[0];
  let added = 0, updated = 0, skipped = 0;
  for (const cols of rows.slice(1)) {
    const x = rowToRecord(head, cols);
    if (!x) continue;
    const r = x.record;
    const cur = S.records.find(o => o.id === r.id);
    if (cur && cur.updated_at >= r.updated_at) { skipped++; continue; }
    // 写真
    r.photos = cur && !zip ? cur.photos : [];
    if (zip) {
      for (const f of x.files) {
        const zf = zip.file('photos/' + f.name);
        if (!zf) continue;
        const blob = new Blob([await zf.async('arraybuffer')], { type: 'image/jpeg' });
        const ph = await makePhoto(blob, true, db.newId('P')).catch(() => null);
        if (!ph) continue;
        ph.blob = blob; ph.hq = f.hq; ph.size = blob.size; // 元の画質のまま
        await db.put('photos', ph);
        r.photos.push({ id: ph.id, hq: f.hq });
      }
      if (cur) await db.delMany('photos', (cur.photos || []).map(p => p.id));
    }
    if (r.photo_main >= r.photos.length) r.photo_main = 0;
    for (const n of r.specimen_nos) { const v = parseSpecimenNo(n); if (v != null) S.settings.nextSpecimen = Math.max(S.settings.nextSpecimen, v + 1); }
    await db.put('records', r);
    if (cur) { Object.assign(cur, r); Object.keys(cur).forEach(k => { if (!(k in r)) delete cur[k]; }); updated++; } else { S.records.push(r); added++; }
  }
  await saveSettings();
  renderMarkers(); renderList(); if (S.view === 'out') renderOut();
  toast(`読み込みました：追加${added}件・更新${updated}件${skipped ? `・変更なし${skipped}件` : ''}`, null, 7000);
  syncGeo();
}

// ---------- 設定 ----------
function famColors() {
  const fams = new Map();
  for (const r of live()) { const k = (r.family_sci || r.family_ja || '').trim(); if (k && !fams.has(k)) fams.set(k, r); }
  if (!fams.size) return '<p class="muted">科が入った記録がまだありません</p>';
  return [...fams.entries()].map(([k, r]) => `<label class="item"><input type="color" data-fc="${esc(k)}" value="${familyColor(r)}" style="width:44px;height:36px;border:0;background:none"><span>${esc(r.family_ja || '')} <small class="muted">${esc(r.family_sci || '')}</small></span></label>`).join('');
}

async function renderSettings() {
  if (S.view !== 'set') return;
  const st = S.settings;
  const areas = await db.getAreas();
  const tiles = await cachedTileCount();
  let est = null; try { est = await navigator.storage.estimate(); } catch {}
  let persisted = null; try { persisted = await navigator.storage.persisted(); } catch {}
  const trash = S.records.filter(r => r.deleted_at).sort((a, b) => b.deleted_at.localeCompare(a.deleted_at));
  const modes = [['normal', '通常'], ['night', '夜間'], ['red', '赤色']];
  $('#set').innerHTML = `
  <div class="card"><h2>表示モード</h2><p>地図の「表示」ボタンでも切り替えられます。赤色は灯火採集のとき、虫が画面に寄りにくい表示です。</p>
    <div class="seg" id="s-mode">${modes.map(([v, n]) => `<button type="button" data-v="${v}" aria-pressed="${st.mode === v}">${n}</button>`).join('')}</div></div>

  <div class="card"><h2>ピンの色</h2><p>地図の「ピン」ボタンでも切り替えられます。</p>
    <div class="seg" id="s-pc"><button type="button" data-v="type" aria-pressed="${st.pinColor === 'type'}">採集・観察で色分け</button><button type="button" data-v="family" aria-pressed="${st.pinColor === 'family'}">科で色分け</button></div>
    <details style="margin-top:10px"><summary>科ごとの色を変える</summary>${famColors()}</details></div>

  <div class="card"><h2>地図の保存（電波がない場所用）</h2>
    <div class="item"><span>日本全体の大まかな地図</span>${st.overviewSaved ? '<span class="badge col">保存済み</span>' : '<button type="button" class="btn sm pri" id="s-ov">保存する</button>'}</div>
    <p style="margin-top:12px">行き先周辺の詳しい地図を保存します。中心は、いま地図に表示している場所です。</p>
    <div class="grid3">
      <div><label class="f" for="s-r">半径</label><select id="s-r"><option value="2">2km</option><option value="5" selected>5km</option><option value="10">10km</option><option value="20">20km</option></select></div>
      <div><label class="f" for="s-z">細かさ</label><select id="s-z"><option value="15">ふつう</option><option value="16" selected>細かい</option><option value="17">とても細かい</option></select></div>
      <div><label class="f" for="s-an">名前</label><input type="text" id="s-an" placeholder="例：高尾山"></div>
    </div>
    <label class="f" for="s-t">地図の種類</label><select id="s-t">${Object.entries(LAYERS).map(([k, v]) => `<option value="${k}" ${k === (st.mapType || 'std') ? 'selected' : ''}>${v.name}</option>`).join('')}</select>
    <p class="muted" id="s-est" style="margin-top:6px"></p>
    <button type="button" class="btn pri" id="s-save">この範囲を保存</button>
    <div style="margin-top:12px">${areas.length ? areas.map(a => `<div class="item"><span>${esc(a.name)}<br><small class="muted">${esc(LAYERS[a.type || 'std'].name)}・${esc(a.date)}・${a.tiles}枚・${(a.bytes / 1048576).toFixed(1)}MB</small></span><button type="button" class="btn sm" data-go="${esc(a.id)}">表示</button><button type="button" class="btn sm dng" data-rm="${esc(a.id)}">削除</button></div>`).join('') : '<p class="muted">保存した範囲はまだありません</p>'}</div>
    <p class="muted" style="margin-top:8px">端末に保存されている地図：${tiles}枚。地図は国土地理院の地理院タイルを使っています。</p></div>

  <div class="card"><h2>採集者・観察者</h2><p>一番上の人が、新しい記録に最初から入ります。同定者の選択肢にも使います。</p>
    <div id="s-rec">${st.recorders.map((n, i) => `<div class="item"><span>${esc(n)}</span>${i ? `<button type="button" class="btn sm" data-top="${i}">一番上へ</button>` : '<span class="badge col">最初に入る</span>'}${st.recorders.length > 1 ? `<button type="button" class="btn sm dng" data-del="${i}">削除</button>` : ''}</div>`).join('')}</div>
    <div class="row" style="margin-top:8px"><input type="text" id="s-recnew" placeholder="名前を追加" style="flex:1"><button type="button" class="btn" id="s-recadd">追加</button></div></div>

  <div class="card"><h2>採集方法の選択肢</h2><p>「その他」はいつも最後に表示され、自由に書けます。</p>
    <div>${st.methods.map((n, i) => `<div class="item"><span>${esc(n)}${TRAP_METHODS.includes(n) ? ' <small class="muted">（設置日・回収日あり）</small>' : ''}</span><button type="button" class="btn sm dng" data-mdel="${i}">削除</button></div>`).join('')}</div>
    <div class="row" style="margin-top:8px"><input type="text" id="s-mnew" placeholder="採集方法を追加" style="flex:1"><button type="button" class="btn" id="s-madd">追加</button></div></div>

  <div class="card"><h2>ラベルの規格</h2>
    <div>${st.presets.map((p, i) => `<div class="item"><span>${esc(p.name)}　${p.w}×${p.h}mm・${p.pt}pt</span>${['s', 'm', 'l'].includes(p.id) ? '' : `<button type="button" class="btn sm dng" data-pdel="${i}">削除</button>`}</div>`).join('')}</div>
    <div class="grid2" style="margin-top:6px">
      <div><label class="f" for="s-pn">名前</label><input type="text" id="s-pn" placeholder="例：細長"></div>
      <div><label class="f" for="s-pt">文字の大きさ（pt）</label><input type="number" id="s-pt" step="0.1" min="2" max="10" value="3.6"></div>
      <div><label class="f" for="s-pw">横（mm）</label><input type="number" id="s-pw" step="0.5" min="8" max="60" value="18"></div>
      <div><label class="f" for="s-ph">縦（mm）</label><input type="number" id="s-ph" step="0.5" min="4" max="40" value="9"></div>
    </div>
    <button type="button" class="btn" id="s-padd" style="margin-top:10px">規格を追加</button></div>

  <div class="card"><h2>個体番号</h2><p>採集の記録を保存すると、ラベルの枚数ぶん通し番号を振ります。AA-9999の次はAB-0001です。</p>
    <label class="f" for="s-next">次に振る番号</label><div class="row"><input type="text" id="s-next" value="${esc(specimenNo(st.nextSpecimen))}" style="max-width:160px" autocapitalize="characters"><button type="button" class="btn" id="s-nextsave">変更</button></div></div>

  <div class="card"><h2>知らせる基準</h2>
    <div class="grid2">
      <div><label class="f" for="s-gps">GPSの誤差（m）がこれより大きいと知らせる</label><input type="number" id="s-gps" value="${st.gpsWarn}" min="5" max="500"></div>
      <div><label class="f" for="s-bk">バックアップを催促するまでの日数</label><input type="number" id="s-bk" value="${st.backupDays}" min="1" max="365"></div>
    </div></div>

  ${bulkRenameCard()}

  <div class="card"><h2>ゴミ箱</h2><p>削除した記録は${TRASH_DAYS}日間ここに残り、その後自動で消えます。</p>
    ${trash.length ? trash.map(r => `<div class="item"><span>${esc(recTitle(r))}<br><small class="muted">${esc(romanDate(r.date))}・削除 ${esc(r.deleted_at.slice(0, 10))}</small></span><button type="button" class="btn sm" data-rs="${esc(r.id)}">元に戻す</button><button type="button" class="btn sm dng" data-hd="${esc(r.id)}">完全に削除</button></div>`).join('') : '<p class="muted">ゴミ箱は空です</p>'}</div>

  <div class="card"><h2>端末の保存容量</h2>
    <p>${est ? `使用中 ${(est.usage / 1048576).toFixed(1)}MB／使える量 約${(est.quota / 1073741824).toFixed(1)}GB` : '確認できません'}<br>
    ${persisted ? '記録は消えにくい設定（永続保存）になっています。' : '永続保存はまだ許可されていません。ホーム画面に追加すると許可されやすくなります。'}<br>
    Chromeの「サイトのデータを削除」やアプリの削除をすると、記録もすべて消えます。定期的にzipを書き出してください。</p></div>

  <p class="muted">採集記録 第3段階　地図・地名・標高：国土地理院</p>`;

  $$('#s-mode button').forEach(b => b.onclick = () => { setMode(b.dataset.v); renderSettings(); });
  $$('#s-pc button').forEach(b => b.onclick = () => { st.pinColor = b.dataset.v; saveSettings(); renderMarkers(); renderSettings(); });
  $$('input[data-fc]').forEach(inp => inp.onchange = () => { st.familyColors[inp.dataset.fc] = inp.value; saveSettings(); renderMarkers(); });
  $('#s-rename').onclick = () => openRename('');
  const ov = $('#s-ov'); if (ov) ov.onclick = saveOverview;
  const est2 = () => {
    const c = S.map.getCenter();
    const t = $('#s-t').value;
    const n = tilesFor(bboxAround(c.lat, c.lng, +$('#s-r').value), 9, +$('#s-z').value, t).length;
    $('#s-est').textContent = `中心 ${coordText(c.lat, c.lng)}・約${n}枚・約${Math.max(1, Math.round(n * LAYERS[t].mb))}MB${n > MAX_TILES ? '（広すぎます）' : ''}`;
  };
  $('#s-r').onchange = est2; $('#s-z').onchange = est2; $('#s-t').onchange = est2; est2();
  $('#s-save').onclick = () => {
    const c = S.map.getCenter();
    saveArea($('#s-an').value.trim() || `${coordText(c.lat, c.lng)} 周辺`, bboxAround(c.lat, c.lng, +$('#s-r').value), +$('#s-z').value, $('#s-t').value);
  };
  $$('[data-go]').forEach(b => b.onclick = async () => {
    const a = (await db.getAreas()).find(x => x.id === b.dataset.go);
    show('map'); S.map.fitBounds([[a.bbox.s, a.bbox.w], [a.bbox.n, a.bbox.e]]);
  });
  $$('[data-rm]').forEach(b => b.onclick = async () => {
    const all = await db.getAreas(); const a = all.find(x => x.id === b.dataset.rm);
    const v = await ask('保存した地図を削除しますか？', `<p>${esc(a.name)}</p>`, [{ label: 'やめる', value: false }, { label: '削除', value: true, cls: 'dng' }]);
    if (!v) return;
    const rest = all.filter(x => x.id !== a.id);
    await removeArea(a, rest); await db.saveAreas(rest); renderSettings();
  });
  $$('[data-top]').forEach(b => b.onclick = () => { const i = +b.dataset.top; const [n] = st.recorders.splice(i, 1); st.recorders.unshift(n); saveSettings(); renderSettings(); });
  $$('[data-del]').forEach(b => b.onclick = () => { st.recorders.splice(+b.dataset.del, 1); saveSettings(); renderSettings(); });
  $('#s-recadd').onclick = () => { const v = $('#s-recnew').value.trim(); if (v && !st.recorders.includes(v)) { st.recorders.push(v); saveSettings(); renderSettings(); } };
  $$('[data-mdel]').forEach(b => b.onclick = () => { st.methods.splice(+b.dataset.mdel, 1); saveSettings(); renderSettings(); });
  $('#s-madd').onclick = () => { const v = $('#s-mnew').value.trim(); if (v && v !== 'その他' && !st.methods.includes(v)) { st.methods.push(v); saveSettings(); renderSettings(); } };
  $$('[data-pdel]').forEach(b => b.onclick = () => {
    const [p] = st.presets.splice(+b.dataset.pdel, 1);
    if (st.presetId === p.id) st.presetId = 'm';
    saveSettings(); renderSettings();
  });
  $('#s-padd').onclick = () => {
    const p = { id: db.newId('L'), name: $('#s-pn').value.trim(), w: +$('#s-pw').value, h: +$('#s-ph').value, pt: +$('#s-pt').value };
    if (!p.name || !(p.w >= 8 && p.h >= 4 && p.pt >= 2)) return toast('名前と寸法を正しく入れてください');
    st.presets.push(p); saveSettings(); renderSettings(); toast(`規格「${p.name}」を追加しました`);
  };
  $('#s-nextsave').onclick = () => {
    const v = parseSpecimenNo($('#s-next').value.trim().toUpperCase());
    if (v == null) return toast('「AA-0001」の形で入れてください');
    st.nextSpecimen = v; saveSettings(); toast(`次の番号を ${specimenNo(v)} にしました`);
  };
  $('#s-gps').onchange = e => { st.gpsWarn = Math.max(5, +e.target.value || 30); saveSettings(); };
  $('#s-bk').onchange = e => { st.backupDays = Math.max(1, +e.target.value || 14); saveSettings(); banners(); };
  $$('[data-rs]').forEach(b => b.onclick = async () => {
    const r = S.records.find(x => x.id === b.dataset.rs); r.deleted_at = null; r.updated_at = stamp();
    await db.put('records', clean(r)); renderMarkers(); renderSettings(); toast('元に戻しました');
  });
  $$('[data-hd]').forEach(b => b.onclick = async () => {
    const v = await ask('完全に削除しますか？', '<p>写真も含めて消え、元に戻せません。</p>', [{ label: 'やめる', value: false }, { label: '完全に削除', value: true, cls: 'dng' }]);
    if (!v) return;
    await hardDelete(S.records.find(x => x.id === b.dataset.hd)); renderSettings();
  });
}

start().then(() => { window.__appStarted = true; }).catch(e => { console.error(e); window.__appFailed && window.__appFailed(e.message); });
