// 端末内の保存（IndexedDB）
import { setSciParts } from './sciname.js';
import { DEFAULT_PRESETS } from './labels.js';

const DB_NAME = 'collect-log';
let dbp;

function open() {
  if (dbp) return dbp;
  dbp = new Promise((res, rej) => {
    const q = indexedDB.open(DB_NAME, 4);
    q.onupgradeneeded = () => {
      const db = q.result;
      if (!db.objectStoreNames.contains('records')) db.createObjectStore('records', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('photos')) db.createObjectStore('photos', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'key' });
      // 第2段階：予定（カレンダー）と候補地
      if (!db.objectStoreNames.contains('plans')) db.createObjectStore('plans', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('places')) db.createObjectStore('places', { keyPath: 'id' });
      // 種の登録（記録する前の種の情報）
      if (!db.objectStoreNames.contains('species')) db.createObjectStore('species', { keyPath: 'id' });
      // 文献記録
      if (!db.objectStoreNames.contains('lit')) db.createObjectStore('lit', { keyPath: 'id' });
    };
    q.onsuccess = () => {
      const d = q.result;
      // 新しい版が開かれたら、この画面はデータベースを手放して読み込み直す（新しい版の起動を止めないため）
      d.onversionchange = () => { d.close(); location.reload(); };
      res(d);
    };
    // 古い版が別の画面で開いたままだと、ここで待たされる
    q.onblocked = () => { if (window.__appFailed) window.__appFailed('別の画面（Chromeのタブやホーム画面のアプリ）で古い版が開いたままです。ほかの画面を閉じてから、読み込み直してください'); };
    q.onerror = () => rej(q.error);
  });
  return dbp;
}

function tx(store, mode, fn) {
  return open().then(db => new Promise((res, rej) => {
    const t = db.transaction(store, mode);
    const s = t.objectStore(store);
    let out;
    Promise.resolve(fn(s)).then(v => { out = v; });
    t.oncomplete = () => res(out);
    t.onerror = () => rej(t.error);
    t.onabort = () => rej(t.error);
  }));
}
const req = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

export const getAll = store => tx(store, 'readonly', s => req(s.getAll()));
export const keys = store => tx(store, 'readonly', s => req(s.getAllKeys()));
export const get = (store, key) => tx(store, 'readonly', s => req(s.get(key)));
const SCI_STORES = ['records', 'lit', 'species'];
let putHook = null;
export const setPutHook = f => { putHook = f; };
const onPut = v => { setSciParts(v); if (putHook) try { putHook(v); } catch (e) { console.error(e); } };
export const put = (store, val) => { if (SCI_STORES.includes(store)) onPut(val); return tx(store, 'readwrite', s => req(s.put(val))); };
export const del = (store, key) => tx(store, 'readwrite', s => req(s.delete(key)));
export const putMany = (store, vals) => { if (SCI_STORES.includes(store)) vals.forEach(onPut); return tx(store, 'readwrite', s => Promise.all(vals.map(v => req(s.put(v))))); };
export const delMany = (store, keys) => tx(store, 'readwrite', s => Promise.all(keys.map(k => req(s.delete(k)))));

// 設定
export const DEFAULT_SETTINGS = {
  recorders: ['桐澤怜央奈'],
  methods: ['灯火', 'スウィーピング', 'ビーティング', 'ルッキング', 'ベイトトラップ', 'FIT'],
  presets: DEFAULT_PRESETS,
  presetId: 'm',
  labelBorder: true,
  nextSpecimen: 0,      // 次に振る個体番号（0 → AA-0001）
  gpsWarn: 30,          // この精度(m)より悪いと知らせる
  backupDays: 14,
  lastBackup: null,
  mode: 'normal',       // normal / night / red
  overviewSaved: false,
  persistAsked: false,
  pinColor: 'type',     // type（採集・観察）/ family（科）
  pinShow: 'both', mapType: 'std', compass: false,      // both / records / places
  familyColors: {},     // 科ごとの色
};
export async function getSettings() {
  const m = await get('meta', 'settings');
  return { ...DEFAULT_SETTINGS, ...(m ? m.value : {}) };
}
export const saveSettings = v => put('meta', { key: 'settings', value: v });

// 保存した地図の範囲
export async function getAreas() { const m = await get('meta', 'areas'); return m ? m.value : []; }
export const saveAreas = v => put('meta', { key: 'areas', value: v });

export function newId(prefix = 'R') {
  return prefix + Date.now().toString(36).toUpperCase() + Math.random().toString(36).slice(2, 5).toUpperCase();
}
