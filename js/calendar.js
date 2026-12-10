// カレンダー（採集の予定と、過去の記録日）
import * as db from './db.js';
import { romanDate, coordText, today, parseDate } from './format.js';
import { TILE_URL, ATTRIBUTION, tilesFor, bboxAround } from './tiles.js';
import { $, $$, esc, S, live, stamp, toast, ask, openSheet, recordRow, fillThumbs, recTitle } from './ui.js';

let cur = (() => { const d = new Date(); return { y: d.getFullYear(), m: d.getMonth() + 1 }; })();
let selected = today();
let planMap = null;

const ymd = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const inPlan = (p, d) => d >= p.start && d <= (p.end || p.start);
const WEEK = ['日', '月', '火', '水', '木', '金', '土'];

export function renderCalendar() {
  const box = $('#cal');
  const first = new Date(cur.y, cur.m - 1, 1), days = new Date(cur.y, cur.m, 0).getDate();
  const byDay = new Map();
  for (const r of live()) { if (r.date) byDay.set(r.date, (byDay.get(r.date) || 0) + 1); }
  const t = today();
  let cells = '';
  for (let i = 0; i < first.getDay(); i++) cells += '<div class="cd empty"></div>';
  for (let d = 1; d <= days; d++) {
    const key = ymd(cur.y, cur.m, d);
    const plans = S.plans.filter(p => inPlan(p, key));
    const n = byDay.get(key) || 0;
    const wd = (first.getDay() + d - 1) % 7;
    cells += `<button type="button" class="cd ${key === t ? 'today' : ''} ${key === selected ? 'sel' : ''} ${wd === 0 ? 'sun' : wd === 6 ? 'sat' : ''}" data-d="${key}" aria-label="${cur.m}月${d}日${plans.length ? ` 予定${plans.length}件` : ''}${n ? ` 記録${n}件` : ''}">
      <span class="dn">${d}</span>${plans.slice(0, 2).map(p => `<span class="pl">${esc(p.name || '予定')}</span>`).join('')}${plans.length > 2 ? `<span class="pl more">+${plans.length - 2}</span>` : ''}${n ? `<span class="rc">${n}件</span>` : ''}</button>`;
  }
  box.innerHTML = `
    <div class="cal-head"><button type="button" class="btn sm" id="cal-prev" aria-label="前の月">‹</button><h2>${cur.y}年${cur.m}月</h2><button type="button" class="btn sm" id="cal-next" aria-label="次の月">›</button><button type="button" class="btn sm" id="cal-today">今日</button></div>
    <div class="cal-grid">${WEEK.map((w, i) => `<div class="wk ${i === 0 ? 'sun' : i === 6 ? 'sat' : ''}">${w}</div>`).join('')}${cells}</div>
    <div class="row" style="margin:12px 0"><button type="button" class="btn pri" id="cal-new">${esc(romanDate(selected))} に予定を作る</button></div>
    <div id="cal-day"></div>
    <h3 class="cal-up">これからの予定</h3><div id="cal-up"></div>`;
  $('#cal-prev').onclick = () => { cur = cur.m === 1 ? { y: cur.y - 1, m: 12 } : { y: cur.y, m: cur.m - 1 }; renderCalendar(); };
  $('#cal-next').onclick = () => { cur = cur.m === 12 ? { y: cur.y + 1, m: 1 } : { y: cur.y, m: cur.m + 1 }; renderCalendar(); };
  $('#cal-today').onclick = () => { const d = new Date(); cur = { y: d.getFullYear(), m: d.getMonth() + 1 }; selected = today(); renderCalendar(); };
  $$('.cd[data-d]').forEach(b => b.onclick = () => { selected = b.dataset.d; renderCalendar(); });
  $('#cal-new').onclick = () => openPlan({ start: selected, end: selected }, true);
  dayPanel();
  const up = S.plans.filter(p => (p.end || p.start) >= t).sort((a, b) => a.start.localeCompare(b.start));
  $('#cal-up').innerHTML = up.length ? up.map(planItem).join('') : '<p class="muted">予定はまだありません</p>';
  $$('#cal-up [data-plan]').forEach(b => b.onclick = () => openPlan(S.plans.find(p => p.id === b.dataset.plan), false));
}

function planItem(p) {
  return `<button type="button" class="plan-item" data-plan="${esc(p.id)}"><b>${esc(p.name || '予定')}</b><span class="muted">${esc(romanDate(p.start))}${p.end && p.end !== p.start ? '–' + esc(romanDate(p.end)) : ''}${p.area_id ? '・地図保存済み' : ''}</span></button>`;
}

async function dayPanel() {
  const plans = S.plans.filter(p => inPlan(p, selected));
  const recs = live().filter(r => r.date === selected).sort((a, b) => (a.time || '').localeCompare(b.time || ''));
  const box = $('#cal-day');
  box.innerHTML = `<h3>${esc(romanDate(selected))}</h3>
    ${plans.map(planItem).join('')}
    ${recs.length ? `<p class="muted" style="margin:8px 0 0">この日の記録 ${recs.length}件</p><ul class="rlist" style="padding:0">${recs.map(r => recordRow({ ...r, _dateText: r.time || '' })).join('')}</ul>` : (plans.length ? '' : '<p class="muted">この日の予定・記録はありません</p>')}`;
  $$('[data-plan]', box).forEach(b => b.onclick = () => openPlan(S.plans.find(p => p.id === b.dataset.plan), false));
  $$('li[data-id]', box).forEach(li => li.onclick = () => S.fn.openRecord(S.records.find(r => r.id === li.dataset.id), false));
  fillThumbs(box);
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
    if (w.lat != null) { const n = tilesFor(bboxAround(w.lat, w.lon, +$('#p-r', el).value), 9, +$('#p-z', el).value).length; $('#p-est', el).textContent = `約${n}枚・約${Math.round(n * 0.06)}MB`; }
  };
  const drawMap = () => {
    if (planMap) { planMap.remove(); planMap = null; }
    planMap = L.map($('#p-map', el), { zoomControl: false, attributionControl: true });
    L.tileLayer(TILE_URL, { maxZoom: 18, crossOrigin: true, attribution: ATTRIBUTION }).addTo(planMap);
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
  $('#p-r', el).onchange = est; $('#p-z', el).onchange = est;
  const place = $('#p-place', el);
  if (place) place.onchange = () => { const c = S.places.find(x => x.id === place.value); if (c) { w.lat = c.lat; w.lon = c.lon; w.place_id = c.id; if (!$('#p-name', el).value) $('#p-name', el).value = c.name; drawMap(); est(); } };
  $('#p-pick', el).onclick = () => {
    read();
    close();
    S.fn.show('map');
    if (w.lat != null) S.map.setView([w.lat, w.lon], 13);
    const done = ({ lat, lon }) => { S.picking = null; $('#toast').hidden = true; openPlan({ ...w, lat, lon, place_id: '' }, isNew); };
    S.picking = done;
    toast('地図を長押しして場所を選ぶか、地図を動かして「中心で決定」を押してください', { label: '中心で決定', fn: () => { const c = S.map.getCenter(); done({ lat: +c.lat.toFixed(6), lon: +c.lng.toFixed(6) }); } }, 0);
  };
  $('#p-save-map', el).onclick = async () => {
    if (!(await save(true))) return;
    const a = await S.fn.saveArea(w.name || '予定の場所', bboxAround(w.lat, w.lon, +$('#p-r', el).value), +$('#p-z', el).value);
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
