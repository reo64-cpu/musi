// 画面どうしで共有する状態と小さな部品
import * as db from './db.js';
import { today, nowTime } from './format.js';

export const $ = (s, el = document) => el.querySelector(s);
export const $$ = (s, el = document) => [...el.querySelectorAll(s)];
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const stamp = (d = new Date()) => `${today(d)} ${nowTime(d)}:${String(d.getSeconds()).padStart(2, '0')}`;
export const fmtAcc = a => a == null ? '' : `±${Math.round(a)}m`;
export const recTitle = r => r.name_ja || r.name_sci || (r.unidentified ? '未同定' : '名前なし');
export const clean = r => { const o = { ...r }; Object.keys(o).forEach(k => { if (k.startsWith('_')) delete o[k]; }); return o; };

// 共有の状態。fn には app.js が画面を動かす関数を入れる
export const S = {
  settings: null, records: [], plans: [], places: [], species: [], lit: [], listMode: 'rec',
  map: null, layer: null, me: null, meAcc: null, pos: null, waiting: null,
  view: 'map', urls: [], filter: null, fn: {},
};
export const live = () => S.records.filter(r => !r.deleted_at);

export const ORDERS = [
  ['コウチュウ目', 'Coleoptera'], ['チョウ目', 'Lepidoptera'], ['ハチ目', 'Hymenoptera'], ['ハエ目', 'Diptera'],
  ['カメムシ目', 'Hemiptera'], ['バッタ目', 'Orthoptera'], ['トンボ目', 'Odonata'], ['カマキリ目', 'Mantodea'],
  ['ゴキブリ目', 'Blattodea'], ['ナナフシ目', 'Phasmatodea'], ['アミメカゲロウ目', 'Neuroptera'], ['ヘビトンボ目', 'Megaloptera'],
  ['ラクダムシ目', 'Raphidioptera'], ['シリアゲムシ目', 'Mecoptera'], ['トビケラ目', 'Trichoptera'], ['カゲロウ目', 'Ephemeroptera'],
  ['カワゲラ目', 'Plecoptera'], ['ハサミムシ目', 'Dermaptera'], ['チャタテムシ目', 'Psocodea'], ['アザミウマ目', 'Thysanoptera'],
  ['ノミ目', 'Siphonaptera'], ['ネジレバネ目', 'Strepsiptera'], ['シロアリモドキ目', 'Embioptera'], ['ガロアムシ目', 'Grylloblattodea'],
  ['シミ目', 'Zygentoma'], ['イシノミ目', 'Archaeognatha'], ['ジュズヒゲムシ目', 'Zoraptera'],
];

// 科の色
export const PALETTE = ['#1f7fb8', '#d9822b', '#2e9e5b', '#b33a8f', '#7a5cc7', '#c9452f', '#1d9aa3', '#8a6d1f', '#d6457a', '#4a6fd1', '#5e8a2e', '#a8551e'];
export const NO_FAMILY = '#8a8f98';
export const familyKey = r => (r.family_sci || r.family_ja || '').trim();
export function familyColor(r) {
  const k = familyKey(r);
  if (!k) return NO_FAMILY;
  const fc = S.settings.familyColors;
  if (!fc[k]) { fc[k] = PALETTE[Object.keys(fc).length % PALETTE.length]; db.saveSettings(S.settings); }
  return fc[k];
}

// 種の見出し（学名を優先して同じ種をまとめる）
export const speciesKey = r => (r.name_sci || '').trim().toLowerCase() || ('ja:' + (r.name_ja || '').trim());

// ---------- 部品 ----------
export function toast(msg, action, ms = 5000) {
  const t = $('#toast');
  t.innerHTML = `<span>${esc(msg)}</span>${action ? `<button type="button">${esc(action.label)}</button>` : ''}`;
  t.hidden = false;
  if (action) $('button', t).onclick = () => { t.hidden = true; action.fn(); };
  clearTimeout(toast.tm);
  if (ms) toast.tm = setTimeout(() => { t.hidden = true; }, ms);
}
export function ask(title, body, buttons) {
  return new Promise(res => {
    $('#dlg-t').textContent = title;
    $('#dlg-b').innerHTML = body;
    $('#dlg-a').innerHTML = buttons.map((b, i) => `<button type="button" class="btn ${b.cls || ''}" data-i="${i}">${esc(b.label)}</button>`).join('');
    $('#dlg').hidden = false;
    $$('#dlg-a button').forEach(el => el.onclick = () => { $('#dlg').hidden = true; res(buttons[+el.dataset.i].value); });
  });
}
export function saveBlob(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
export function loadScript(src) {
  return new Promise((res, rej) => {
    if ($(`script[src="${src}"]`)) return res();
    const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = rej; document.head.appendChild(s);
  });
}
export async function thumbUrl(r) {
  const p = (r.photos || [])[r.photo_main || 0] || (r.photos || [])[0];
  if (!p) return '';
  const ph = await db.get('photos', p.id);
  if (!ph) return '';
  const u = URL.createObjectURL(ph.thumb || ph.blob); S.urls.push(u); return u;
}
export function freeUrls() { S.urls.forEach(u => URL.revokeObjectURL(u)); S.urls = []; }

// 全画面のシート（記録・予定・種の詳しい画面で使う）
export function openSheet(title, bodyHtml, { save, onClose } = {}) {
  const sh = $('#sheet');
  sh.innerHTML = `<header class="sh-head"><button type="button" id="sh-close" aria-label="閉じる">✕</button><h2>${esc(title)}</h2>${save ? `<button type="button" class="save" id="sh-save">${esc(save)}</button>` : ''}</header><div class="sh-body">${bodyHtml}</div>`;
  sh.hidden = false;
  const close = () => { sh.hidden = true; sh.innerHTML = ''; onClose && onClose(); };
  $('#sh-close').onclick = close;
  return { el: sh, close };
}

// 一覧の1行
export function recordRow(r, extra = '') {
  return `<li data-id="${esc(r.id)}"><span class="noimg"></span><div>
    <div class="nm">${esc(recTitle(r))}${r.unidentified ? ' <span class="badge wait">未同定</span>' : ''}${r.no_ja ? ' <span class="badge wait2">和名なし</span>' : ''}</div>${r.name_sci ? `<div class="sci">${esc(r.name_sci)}</div>` : ''}
    <div class="meta">${esc(r._dateText || '')}　${esc([(r.prefecture || '') + (r.city || ''), r.locality].filter(Boolean).join(' '))}</div>${extra}</div>
    <div><span class="badge ${r.record_type === '観察' ? 'obs' : 'col'}">${esc(r.record_type)}</span>${r.geo_pending ? '<br><span class="badge wait" title="電波が入ったら地名と標高を入れます">地名待ち</span>' : ''}</div></li>`;
}
export async function fillThumbs(ul) {
  for (const li of $$('li[data-id]', ul)) {
    const r = S.records.find(x => x.id === li.dataset.id);
    if (!r) continue;
    const u = await thumbUrl(r);
    const ni = $('.noimg', li);
    if (u && ni) ni.outerHTML = `<img src="${u}" alt="" loading="lazy">`;
  }
}
