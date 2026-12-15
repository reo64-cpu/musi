// CSV と zip（CSV＋写真）の書き出し・読み込み
import { sciParts, setSciParts } from './sciname.js';

export const COLUMNS = [
  'id', 'record_type', 'date', 'time', 'recorder',
  'name_ja', 'name_sci', 'genus', 'epithet', 'order_ja', 'order_sci', 'family_ja', 'family_sci', 'subfamily_ja', 'subfamily_sci',
  'unidentified', 'no_ja', 'sex', 'count', 'label_count', 'specimen_nos', 'identifier', 'id_year',
  'lat', 'lon', 'gps_accuracy_m', 'elevation_m', 'prefecture', 'city', 'locality', 'locality_auto',
  'method', 'method_other', 'trap_set_date', 'trap_collect_date', 'trap_due_date', 'notes', 'label_printed', 'label_printed_data', 'label_printed_id',
  'photo_1', 'photo_2', 'photo_3', 'photo_4', 'photo_5', 'photo_6', 'photo_7', 'photo_8', 'photo_9', 'photo_10',
  'photo_main', 'photo_hq', 'place_manual', 'elev_manual', 'geo_pending',
  'created_at', 'updated_at', 'deleted_at',
];
const BOOL = ['locality_auto', 'unidentified', 'no_ja', 'label_printed', 'label_printed_data', 'label_printed_id', 'place_manual', 'elev_manual', 'geo_pending'];
const NUM = ['count', 'label_count', 'lat', 'lon', 'gps_accuracy_m', 'elevation_m', 'photo_main'];

export const photoName = (rid, i) => `${rid}_${i + 1}.jpg`;

function cell(v) {
  if (v == null) return '';
  const s = String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function recordToRow(r) {
  const o = { ...r, ...sciParts(r.name_sci), specimen_nos: (r.specimen_nos || []).join(';'), label_printed: r.label_printed_data && r.label_printed_id };
  (r.photos || []).forEach((p, i) => { o[`photo_${i + 1}`] = photoName(r.id, i); });
  o.photo_main = (r.photos || []).length ? (r.photo_main || 0) + 1 : '';
  o.photo_hq = (r.photos || []).map(p => p.hq ? 1 : 0).join(';');
  BOOL.forEach(k => { o[k] = r[k] ? 1 : 0; });
  return COLUMNS.map(k => cell(o[k]));
}

export function toCSV(records) {
  const lines = [COLUMNS.join(','), ...records.map(r => recordToRow(r).join(','))];
  return '﻿' + lines.join('\r\n') + '\r\n';
}

export function parseCSV(text) {
  text = text.replace(/^﻿/, '');
  const rows = []; let row = [], f = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; }
      else f += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(f); f = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(f); rows.push(row); row = []; f = '';
    } else f += c;
  }
  if (f !== '' || row.length) { row.push(f); rows.push(row); }
  return rows.filter(r => r.some(x => x !== ''));
}

// CSVの1行 → 記録（写真は photoFiles に名前だけ返す）
export function rowToRecord(head, cols) {
  const o = {};
  head.forEach((h, i) => { o[h.trim()] = cols[i] ?? ''; });
  const r = {};
  for (const k of COLUMNS) {
    if (/^photo_\d+$/.test(k) || ['genus', 'epithet', 'photo_main', 'photo_hq', 'specimen_nos'].includes(k)) continue;
    let v = o[k] ?? '';
    if (BOOL.includes(k)) v = v === '1' || v === 'true';
    else if (NUM.includes(k)) v = v === '' ? null : Number(v);
    r[k] = v;
  }
  if (!r.id) return null;
  // 属名・種小名の列だけが入っているときは、学名を組み立てる
  if (!String(r.name_sci || '').trim() && (o.genus || o.epithet)) setSciParts(Object.assign(r, { genus: o.genus, epithet: o.epithet }));
  // 第1段階のCSV（印刷済みの列が1つだけ）にも対応
  if (!('label_printed_data' in o) && r.label_printed) { r.label_printed_data = true; r.label_printed_id = true; }
  delete r.label_printed;
  if (r.record_type !== '観察') r.record_type = '採集';
  r.count = r.count || 1; r.label_count = r.label_count || r.count;
  r.specimen_nos = (o.specimen_nos || '').split(';').map(s => s.trim()).filter(Boolean);
  r.deleted_at = r.deleted_at || null;
  const hq = (o.photo_hq || '').split(';');
  const files = [];
  for (let i = 1; i <= 10; i++) if (o[`photo_${i}`]) files.push({ name: o[`photo_${i}`], hq: hq[files.length] === '1' });
  r.photo_main = o.photo_main ? Math.max(0, Number(o.photo_main) - 1) : 0;
  return { record: r, files };
}

// 予定と候補地のCSV
export const PLAN_COLUMNS = ['id', 'name', 'start', 'end', 'lat', 'lon', 'memo', 'place_id', 'area_id', 'created_at', 'updated_at'];
export const PLACE_COLUMNS = ['id', 'name', 'lat', 'lon', 'memo', 'created_at', 'updated_at'];
const simpleCSV = (cols, list) => '\uFEFF' + [cols.join(','), ...list.map(o => cols.map(k => cell(o[k])).join(','))].join('\r\n') + '\r\n';
export const SPECIES_COLUMNS = ['id', 'name_ja', 'no_ja', 'name_sci', 'genus', 'epithet', 'order_ja', 'order_sci', 'family_ja', 'family_sci', 'subfamily_ja', 'subfamily_sci', 'memo', 'created_at', 'updated_at'];
export const speciesToCSV = list => simpleCSV(SPECIES_COLUMNS, list.map(o => ({ ...o, ...sciParts(o.name_sci), no_ja: o.no_ja ? 1 : 0 })));
export const LIT_COLUMNS = ['id', 'name_ja', 'no_ja', 'name_sci', 'genus', 'epithet', 'order_ja', 'order_sci', 'family_ja', 'family_sci', 'subfamily_ja', 'subfamily_sci', 'prefecture', 'city', 'locality', 'lat', 'lon', 'lat_src', 'date_text', 'year', 'month', 'month_to', 'day', 'count', 'collector', 'ref', 'ref_title', 'authors', 'ref_year', 'ref_journal', 'ref_issue', 'ref_pages', 'ref_source', 'memo', 'created_at', 'updated_at'];
export const litToCSV = list => simpleCSV(LIT_COLUMNS, list.map(o => ({ ...o, authors: (o.authors || []).join('; '), no_ja: o.no_ja ? 1 : 0, ...sciParts(o.name_sci) })));
export const plansToCSV = list => simpleCSV(PLAN_COLUMNS, list);
export const placesToCSV = list => simpleCSV(PLACE_COLUMNS, list);
export function csvToObjects(text) {
  const rows = parseCSV(text);
  if (rows.length < 2) return [];
  const head = rows[0].map(h => h.trim());
  return rows.slice(1).map(c => {
    const o = {};
    head.forEach((h, i) => { o[h] = c[i] ?? ''; });
    for (const k of ['lat', 'lon']) if (k in o) o[k] = o[k] === '' || o[k] == null ? null : Number(o[k]);
    for (const k of ['year', 'month', 'month_to', 'day', 'count', 'ref_year']) if (k in o && o[k] !== '') o[k] = Number(o[k]);
    if ('authors' in o) o.authors = String(o.authors || '').split(/\s*;\s*/).filter(Boolean);
    if ('no_ja' in o) o.no_ja = ['1', 'true', 'TRUE'].includes(String(o.no_ja));
    return o;
  }).filter(o => o.id);
}
