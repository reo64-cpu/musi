// オフラインで動かすためのサービスワーカー
const VERSION = 'v3.8.1';
const APP = 'app-' + VERSION;
const TILES = 'tiles-v1';
// めったに変わらない大きなファイル（ライブラリ・フォント）。中身を変えたときだけ番号を上げる
const LIB = 'lib-v1';
const LIB_FILES = [
  'vendor/leaflet.js', 'vendor/leaflet.css', 'vendor/pdf-lib.min.js', 'vendor/fontkit.umd.min.js', 'vendor/jszip.min.js',
  'fonts/NotoSansJP-Regular.woff2', 'fonts/NotoSerif-Italic.woff2',
];
const FILES = [
  './', 'index.html', 'manifest.webmanifest', 'css/app.css',
  'js/app.js', 'js/db.js', 'js/format.js', 'js/geo.js', 'js/muni.js', 'js/tiles.js', 'js/photos.js', 'js/csv.js', 'js/labels.js', 'js/ui.js', 'js/search.js', 'js/species.js', 'js/calendar.js', 'js/rename.js', 'js/astro.js', 'js/field.js', 'js/registry.js', 'js/lit.js', 'js/sciname.js', 'js/coord.js', 'js/taxdict.js',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png', 'icons/icon-maskable-192.png', 'icons/icon.svg',
];

self.addEventListener('install', e => {
  // ブラウザに残っている古いファイルを使わず、必ずサーバーから取り直す
  // （古いファイルと新しいファイルが混ざると、アプリが起動しなくなるため）
  e.waitUntil(Promise.all([
    caches.open(APP).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))),
    // ライブラリ・フォントは、まだ持っていないものだけ取る
    caches.open(LIB).then(async c => { for (const f of LIB_FILES) if (!(await c.match(f))) await c.add(new Request(f, { cache: 'reload' })); }),
  ]).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => (k.startsWith('app-') && k !== APP) || (k.startsWith('lib-') && k !== LIB)).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  // 地図タイル：保存済みならそれを使い、なければ取得して保存
  if (u.hostname === 'cyberjapandata.gsi.go.jp') {
    e.respondWith(caches.open(TILES).then(async c => {
      const hit = await c.match(e.request.url);
      if (hit) return hit;
      try {
        const r = await fetch(e.request);
        if (r.ok && r.type !== 'opaque') c.put(e.request.url, r.clone());
        return r;
      } catch { return new Response('', { status: 504 }); }
    }));
    return;
  }
  // 地名・標高の問い合わせはネットワークのみ
  if (u.origin !== self.location.origin) return;
  // アプリ本体：保存済みを優先
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(hit => hit || fetch(e.request)));
});
