// カレンダー（採集の予定、過去の記録、設置中のトラップ）
import * as db from './db.js';
import { romanDate, coordText, today, parseDate, isTrap, distance, fmtDist } from './format.js';
import { LAYERS, ATTRIBUTION, tilesFor, bboxAround } from './tiles.js';
import { moonAge, moonName, moonLightNote, moonSvg, sunTimes } from './astro.js';
import { $, $$, esc, S, live, stamp, toast, ask, openSheet, recordRow, fillThumbs, recTitle } from './ui.js';

let cur = (() => { const d = new Date(); return { y: d.getFullYear(), m: d.getMonth() + 1 }; })();
let selected = today();
let mode = 'plan'; // plan | rec | trap
let planMap = null;

const ymd = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const inPlan = (p, d) => d >= p.start && d <= (p.end || p.start);
const WEEK = ['日', '月', '火', '水', '木', '金', '土'];
const ym = c => `${c.y}-${String(c.m).padStart(2, '0')}`;

// 設置中のトラップ（FIT・ベイトトラップで、回収日が空のもの）
export const openTraps = () => live().filter(r => isTrap(r) && !r.trap_collect_date).sort((a, b) => (a.trap_due_date || '9999').localeCompare(b.trap_due_date || '9999'));

export function renderCalendar() {
  const box = $('#cal');
  const traps = openTraps();
  const seg = `<div class="seg cal-seg" role="group" aria-label="カレンダーの種類">${[['plan', '予定'], ['rec', '過去の記録'], ['trap', `トラップ${traps.length ? ` ${traps.length}` : ''}`]].map(([v, n]) => `<button type="button" data-m="${v}" aria-pressed="${mode === v}">${n}</button>`).join('')}</div>`;
  if (mode === 'trap') { box.innerHTML = seg + trapList(traps); bindSeg(box); bindTraps(box); return; }

  const first = new Date(cur.y, cur.m - 1, 1), days = new Date(cur.y, cur.m, 0).getDate();
  const byDay = new Map();
  for (const r of live()) { if (r.date) { if (!byDay.has(r.date)) byDay.set(r.date, []); byDay.get(r.date).push(r); } }
  const due = new Map();
  for (const r of traps) if (r.trap_due_date) due.set(r.trap_due_date, (due.get(r.trap_due_date) || 0) + 1);
  const t = today();
  let cells = '';
  for (let i = 0; i < first.getDay(); i++) cells += '<div class="cd empty"></div>';
  for (let d = 1; d <= days; d++) {
    const key = ymd(cur.y, cur.m, d);
    const recs = byDay.get(key) || [];
    const n = recs.length;
    const wd = (first.getDay() + d - 1) % 7;
    const cls = `${key === t ? 'today' : ''} ${key === selected ? 'sel' : ''} ${wd === 0 ? 'sun' : wd === 6 ? 'sat' : ''}`;
    if (mode === 'plan') {
      const plans = S.plans.filter(p => inPlan(p, key));
      const dn = due.get(key) || 0;
      cells += `<button type="button" class="cd ${cls}" data-d="${key}" aria-label="${cur.m}月${d}日${plans.length ? ` 予定${plans.length}件` : ''}${dn ? ` 回収予定${dn}件` : ''}${n ? ` 記録${n}件` : ''}">
        <span class="dn">${d}</span>${moonSvg(moonAge(key), 12)}${plans.slice(0, 2).map(p => `<span class="pl">${esc(p.name || '予定')}</span>`).join('')}${plans.length > 2 ? `<span class="pl more">+${plans.length - 2}</span>` : ''}${dn ? `<span class="due">回収${dn}</span>` : ''}${n ? `<span class="rc">${n}件</span>` : ''}</button>`;
    } else {
      const names = [...new Set(recs.map(recTitle))];
      const heat = n ? (n >= 10 ? 3 : n >= 4 ? 2 : 1) : 0;
      cells += `<button type="button" class="cd ${cls} ${heat ? 'heat' + heat : ''}" data-d="${key}" aria-label="${cur.m}月${d}日${n ? ` 記録${n}件` : ''}">
        <span class="dn">${d}</span>${names.slice(0, 2).map(x => `<span class="sp">${esc(x)}</span>`).join('')}${names.length > 2 ? `<span class="sp muted">ほか${names.length - 2}種</span>` : ''}${n ? `<span class="rc">${n}件</span>` : ''}</button>`;
    }
  }
  // 記録のある月（前後へ移動する用）
  const months = [...new Set(live().map(r => (r.date || '').slice(0, 7)).filter(Boolean))].sort();
  const prevRec = months.filter(x => x < ym(cur)).pop(), nextRec = months.find(x => x > ym(cur));
  const monthRecs = live().filter(r => (r.date || '').startsWith(ym(cur)));
  const monthSp = new Set(monthRecs.filter(r => r.name_ja || r.name_sci).map(r => (r.name_sci || r.name_ja).toLowerCase()));
  box.innerHTML = `${seg}
    <div class="cal-head"><button type="button" class="btn sm" id="cal-prev" aria-label="前の月">‹</button><h2>${cur.y}年${cur.m}月</h2><button type="button" class="btn sm" id="cal-next" aria-label="次の月">›</button><button type="button" class="btn sm" id="cal-today">今日</button></div>
    ${mode === 'rec' ? `<div class="msum"><span>この月の記録 <b>${monthRecs.length}</b>件・<b>${monthSp.size}</b>種</span>
      ${monthRecs.length ? '<button type="button" class="btn sm" id="cal-onmap">地図で見る</button>' : ''}
      <span style="flex:1"></span>
      <button type="button" class="btn sm" id="cal-prec" ${prevRec ? '' : 'disabled'}>‹ 記録のある月</button><button type="button" class="btn sm" id="cal-nrec" ${nextRec ? '' : 'disabled'}>記録のある月 ›</button></div>` : ''}
    <div class="cal-grid">${WEEK.map((w, i) => `<div class="wk ${i === 0 ? 'sun' : i === 6 ? 'sat' : ''}">${w}</div>`).join('')}${cells}</div>
    ${mode === 'plan' ? `<div class="row" style="margin:12px 0"><button type="button" class="btn pri" id="cal-new">${esc(romanDate(selected))} に予定を作る</button></div>` : ''}
    <div id="cal-day"></div>
    ${mode === 'plan' ? '<h3 class="cal-up">これからの予定</h3><div id="cal-up"></div>' : ''}`;
  bindSeg(box);
  const go = c => { cur = c; renderCalendar(); };
  $('#cal-prev').onclick = () => go(cur.m === 1 ? { y: cur.y - 1, m: 12 } : { y: cur.y, m: cur.m - 1 });
  $('#cal-next').onclick = () => go(cur.m === 12 ? { y: cur.y + 1, m: 1 } : { y: cur.y, m: cur.m + 1 });
  $('#cal-today').onclick = () => { const d = new Date(); selected = today(); go({ y: d.getFullYear(), m: d.getMonth() + 1 }); };
  $$('.cd[data-d]').forEach(b => b.onclick = () => { selected = b.dataset.d; renderCalendar(); });
  if (mode === 'rec') {
    const jump = s => { const [y, m] = s.split('-').map(Number); go({ y, m }); };
    if (prevRec) $('#cal-prec').onclick = () => jump(prevRec);
    if (nextRec) $('#cal-nrec').onclick = () => jump(nextRec);
    const om = $('#cal-onmap'); if (om) om.onclick = () => S.fn.focusRecords(monthRecs, `${cur.y}年${cur.m}月の記録`);
  } else {
    $('#cal-new').onclick = () => openPlan({ start: selected, end: selected }, true);
    const up = S.plans.filter(p => (p.end || p.start) >= t).sort((a, b) => a.start.localeCompare(b.start));
    $('#cal-up').innerHTML = up.length ? up.map(planItem).join('') : '<p class="muted">予定はまだありません</p>';
    $$('#cal-up [data-plan]').forEach(b => b.onclick = () => openPlan(S.plans.find(p => p.id === b.dataset.plan), false));
  }
  dayPanel();
}
function bindSeg(box) { $$('.cal-seg button', box).forEach(b => b.onclick = () => { mode = b.dataset.m; renderCalendar(); }); }

function planItem(p) {
  return `<button type="button" class="plan-item" data-plan="${esc(p.id)}"><b>${esc(p.name || '予定')}</b><span class="muted">${esc(romanDate(p.start))}${p.end && p.end !== p.start ? '–' + esc(romanDate(p.end)) : ''}${p.area_id ? '・地図保存済み' : ''}</span></button>`;
}

// 月齢と日の出・日の入り。場所は、その日の予定の場所→現在地→地図の中心
function skyLine(day, plans) {
  const pl = plans.find(p => p.lat != null);
  let pos, where;
  if (pl) { pos = { lat: pl.lat, lon: pl.lon }; where = '予定の場所'; }
  else if (S.pos) { pos = S.pos; where = '現在地'; }
  else { const c = S.map.getCenter(); pos = { lat: c.lat, lon: c.lng }; where = '地図の中心'; }
  const age = moonAge(day), st = sunTimes(day, pos.lat, pos.lon), note = moonLightNote(age);
  return `<div class="daysky">${moonSvg(age, 22)}<span>月齢 ${age.toFixed(1)}（${moonName(age)}）${note ? `・${note}` : ''}</span><span>日の出 ${st.rise || '—'}・日の入り ${st.set || '—'}<small>（${where}）</small></span></div>`;
}

async function dayPanel() {
  const plans = S.plans.filter(p => inPlan(p, selected));
  const recs = live().filter(r => r.date === selected).sort((a, b) => (a.time || '').localeCompare(b.time || ''));
  const box = $('#cal-day');
  box.innerHTML = `<h3>${esc(romanDate(selected))}</h3>${skyLine(selected, plans)}
    ${mode === 'plan' ? plans.map(planItem).join('') : ''}
    ${recs.length ? `<div class="row" style="margin:8px 0 0"><span class="muted" style="flex:1">この日の記録 ${recs.length}件</span><button type="button" class="btn sm" id="day-onmap">地図で見る</button></div><ul class="rlist" style="padding:0">${recs.map(r => recordRow({ ...r, _dateText: r.time || '' })).join('')}</ul>` : (plans.length && mode === 'plan' ? '' : '<p class="muted">この日の記録はありません</p>')}`;
  $$('[data-plan]', box).forEach(b => b.onclick = () => openPlan(S.plans.find(p => p.id === b.dataset.plan), false));
  $$('li[data-id]', box).forEach(li => li.onclick = () => S.fn.openRecord(S.records.find(r => r.id === li.dataset.id), false));
  const om = $('#day-onmap', box); if (om) om.onclick = () => S.fn.focusRecords(recs, `${romanDate(selected)}の記録`);
  fillThumbs(box);
}

// 設置中のトラップ一覧
function trapList(traps) {
  const t = today();
  if (!traps.length) return '<p class="muted">設置中のトラップはありません。採集方法がFITかベイトトラップで、回収日が空の記録がここに出ます。</p>';
  return `<p class="muted">回収予定日が近い順です。回収予定日は「予定」のカレンダーにも表示されます。</p>` + traps.map(r => {
    const over = r.trap_due_date && r.trap_due_date < t;
    const d = S.pos && r.lat != null ? `・ここから${fmtDist(distance(S.pos, r))}` : '';
    return `<div class="trap ${over ? 'over' : ''}"><b>${esc(r.method)}</b>　${esc(r.locality || [r.prefecture, r.city].join('') || coordText(r.lat, r.lon))}
      <div class="muted">設置 ${esc(romanDate(r.trap_set_date || r.date))}${r.trap_due_date ? `・回収予定 ${esc(romanDate(r.trap_due_date))}${over ? '（過ぎています）' : r.trap_due_date === t ? '（今日）' : ''}` : '・回収予定日なし'}${d}</div>
      <div class="muted">${esc(recTitle(r))}</div>
      <div class="row"><button type="button" class="btn sm" data-tnav="${esc(r.id)}">案内</button><button type="button" class="btn sm" data-topen="${esc(r.id)}">開く</button><button type="button" class="btn sm pri" data-tdone="${esc(r.id)}">今日回収した</button></div></div>`;
  }).join('');
}
function bindTraps(box) {
  const find = id => S.records.find(r => r.id === id);
  $$('[data-tnav]', box).forEach(b => b.onclick = () => { const r = find(b.dataset.tnav); S.fn.startNav({ lat: r.lat, lon: r.lon, name: `${r.method} ${r.locality || ''}` }); });
  $$('[data-topen]', box).forEach(b => b.onclick = () => S.fn.openRecord(find(b.dataset.topen), false));
  $$('[data-tdone]', box).forEach(b => b.onclick = async () => {
    const r = { ...find(b.dataset.tdone), trap_collect_date: today() };
    await S.fn.saveRecordObj(r);
    renderCalendar();
    toast('回収日を今日にしました', { label: '元に戻す', fn: async () => { await S.fn.saveRecordObj({ ...r, trap_collect_date: '' }); renderCalendar(); } });
  });
}

// 予定の作成・編集
export async function openPlan(plan, isNew) {
  const w = { id: plan.id || db.newId('E'), name: '', start: today(), end: '', memo: '', lat: null, lon: null, place_id: '', area_id: '', created_at: stamp(), ...plan };
  if (!w.end) w.end = w.start;
  const areas = await db.getAreas();
  const area = areas.find(a => a.id === w.area_id);
  const recs = live().filter(r => r.date >= w.start && r.date <= w.end);
  const { el, close } = openSheet(isNew ? '新しい予定' : '予定', `
    <label class="f" for="p-name">予定名</label><input type="text" id="p-name" value="${esc(w.name)}" placeholder="例：高尾山 灯火採集">
    <div class="grid2">
      <div><label class="f" for="p-start">いつから</label><input type="date" id="p-start" value="${esc(w.start)}"></div>
      <div><label class="f" for="p-end">いつまで</label><input type="date" id="p-end" value="${esc(w.end)}"></div>
    </div>
    <h3>行く場所</h3>
    <p class="note" id="p-coord"></p>
    <div id="p-map" class="minimap"></div>
    <div class="row" style="margin-top:8px">
      <button type="button" class="btn sm" id="p-pick">地図で選ぶ</button>
      ${S.places.length ? `<select id="p-place" style="width:auto;flex:1"><option value="">候補地から選ぶ</option>${S.places.map(c => `<option value="${esc(c.id)}">☆ ${esc(c.name || coordText(c.lat, c.lon))}</option>`).join('')}</select>` : ''}
    </div>
    <div class="card" style="margin-top:12px"><b>この場所の地図を保存</b>
      <p id="p-area" style="margin:6px 0">${area ? `保存済み（${esc(area.date)}・${(area.bytes / 1048576).toFixed(1)}MB）` : 'まだ保存していません。電波がない場所に行くなら、出発前に保存してください。'}</p>
      <div class="grid2"><div><label class="f" for="p-r">半径</label><select id="p-r"><option value="2">2km</option><option value="5" selected>5km</option><option value="10">10km</option></select></div>
      <div><label class="f" for="p-z">細かさ</label><select id="p-z"><option value="15">ふつう</option><option value="16" selected>細かい</option><option value="17">とても細かい</option></select></div></div>
      <label class="f" for="p-t">地図の種類</label><select id="p-t">${Object.entries(LAYERS).map(([k, v]) => `<option value="${k}" ${k === (S.settings.mapType || 'std') ? 'selected' : ''}>${v.name}</option>`).join('')}</select>
      <p class="note" id="p-est"></p>
      <button type="button" class="btn" id="p-save-map" style="margin-top:6px">${area ? '保存し直す' : '地図を保存する'}</button></div>
    <h3>メモ</h3>
    <textarea id="p-memo" placeholder="持ち物、交通手段、ねらう種など">${esc(w.memo)}</textarea>
    ${recs.length ? `<h3>この予定の日の記録（${recs.length}件）</h3><ul class="rlist" id="p-recs" style="padding:0">${recs.map(r => recordRow({ ...r, _dateText: romanDate(r.date) })).join('')}</ul>` : ''}
    <div class="sh-foot"><button type="button" class="btn pri" id="p-ok">保存</button>${isNew ? '' : '<button type="button" class="btn dng" id="p-del">削除</button>'}</div>`,
    { save: '保存', onClose: () => { if (planMap) { planMap.remove(); planMap = null; } } });
  const read = () => { w.name = $('#p-name', el).value.trim(); w.start = $('#p-start', el).value; w.end = $('#p-end', el).value || w.start; w.memo = $('#p-memo', el).value; if (w.end < w.start) w.end = w.start; };
  const est = () => {
    $('#p-coord', el).textContent = w.lat != null ? `${coordText(w.lat, w.lon)}${w.place_id ? '（候補地）' : ''}` : '場所はまだ決まっていません';
    $('#p-save-map', el).disabled = w.lat == null;
    if (w.lat != null) { const ty = $('#p-t', el).value; const n = tilesFor(bboxAround(w.lat, w.lon, +$('#p-r', el).value), 9, +$('#p-z', el).value, ty).length; $('#p-est', el).textContent = `約${n}枚・約${Math.max(1, Math.round(n * LAYERS[ty].mb))}MB`; }
  };
  const drawMap = () => {
    if (planMap) { planMap.remove(); planMap = null; }
    planMap = L.map($('#p-map', el), { zoomControl: false, attributionControl: true });
    const ly = LAYERS[S.settings.mapType] || LAYERS.std;
    L.tileLayer(ly.url, { maxZoom: 18, maxNativeZoom: ly.maxNative, crossOrigin: true, attribution: ATTRIBUTION }).addTo(planMap);
    planMap.attributionControl.setPrefix(false);
    if (w.lat != null) { L.circleMarker([w.lat, w.lon], { radius: 8, color: '#fff', weight: 2, fillColor: '#d9822b', fillOpacity: 1 }).addTo(planMap); planMap.setView([w.lat, w.lon], 12); }
    else planMap.setView(S.map.getCenter(), Math.min(S.map.getZoom(), 10));
  };
  const save = async (silent) => {
    read();
    if (!w.start) { toast('日付を入れてください'); return false; }
    w.updated_at = stamp();
    await db.put('plans', { ...w });
    const i = S.plans.findIndex(p => p.id === w.id); if (i >= 0) S.plans[i] = { ...w }; else S.plans.push({ ...w });
    isNew = false;
    if (!silent) toast('予定を保存しました');
    return true;
  };
  setTimeout(() => { drawMap(); est(); }, 30);
  $('#p-r', el).onchange = est; $('#p-z', el).onchange = est; $('#p-t', el).onchange = est;
  const place = $('#p-place', el);
  if (place) place.onchange = () => { const c = S.places.find(x => x.id === place.value); if (c) { w.lat = c.lat; w.lon = c.lon; w.place_id = c.id; if (!$('#p-name', el).value) $('#p-name', el).value = c.name; drawMap(); est(); } };
  $('#p-pick', el).onclick = () => {
    read();
    close();
    S.fn.startCursor({
      title: '予定の場所に十字を合わせてください', at: w.lat != null ? { lat: w.lat, lon: w.lon, zoom: 13 } : null,
      onCancel: () => openPlan({ ...w }, isNew),
      actions: [{ label: 'ここに決める', cls: 'pri', fn: ({ lat, lon }) => openPlan({ ...w, lat, lon, place_id: '' }, isNew) }],
    });
  };
  $('#p-save-map', el).onclick = async () => {
    if (!(await save(true))) return;
    const a = await S.fn.saveArea(w.name || '予定の場所', bboxAround(w.lat, w.lon, +$('#p-r', el).value), +$('#p-z', el).value, $('#p-t', el).value);
    if (a) {
      w.area_id = a.id; await save(true);
      if ($('#p-area', el)) $('#p-area', el).textContent = `保存済み（${a.date}・${(a.bytes / 1048576).toFixed(1)}MB）`;
    }
  };
  const ok = async () => { if (await save()) { close(); selected = w.start; const d = parseDate(w.start); cur = { y: d.y, m: d.m }; S.fn.show('cal'); } };
  $('#sh-save').onclick = ok; $('#p-ok', el).onclick = ok;
  if (!isNew) $('#p-del', el).onclick = async () => {
    const v = await ask('予定を削除しますか？', `<p>${esc(w.name || '予定')}</p><p>保存した地図は残ります（設定画面から削除できます）。</p>`, [{ label: 'やめる', value: false }, { label: '削除', value: true, cls: 'dng' }]);
    if (!v) return;
    await db.del('plans', w.id); S.plans = S.plans.filter(p => p.id !== w.id); close(); if (S.view === 'cal') renderCalendar();
  };
  const ul = $('#p-recs', el);
  if (ul) { $$('li[data-id]', ul).forEach(li => li.onclick = () => { close(); S.fn.openRecord(S.records.find(r => r.id === li.dataset.id), false); }); fillThumbs(ul); }
}
