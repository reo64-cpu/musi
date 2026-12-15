// 地図（国土地理院の地図タイル）を端末に保存する
export const TILE_URL = 'https://cyberjapandata.gsi.go.jp/xyz/std/{z}/{x}/{y}.png';
// 地図の種類（すべて国土地理院の地理院タイル）
export const LAYERS = {
  std: { name: '標準地図', url: TILE_URL, maxNative: 18, mb: 0.06 },
  photo: { name: '航空写真', url: 'https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/{z}/{x}/{y}.jpg', maxNative: 18, mb: 0.03 },
  relief: { name: '陰影起伏図', url: 'https://cyberjapandata.gsi.go.jp/xyz/hillshademap/{z}/{x}/{y}.png', maxNative: 16, mb: 0.02 },
};
export const TILE_CACHE = 'tiles-v1';
export const ATTRIBUTION = '<a href="https://maps.gsi.go.jp/development/ichiran.html" target="_blank" rel="noopener">国土地理院</a>';

const lon2x = (lon, z) => Math.floor((lon + 180) / 360 * 2 ** z);
const lat2y = (lat, z) => {
  const r = lat * Math.PI / 180;
  return Math.floor((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * 2 ** z);
};
export const tileUrl = (z, x, y, type = 'std') => (LAYERS[type] || LAYERS.std).url.replace('{z}', z).replace('{x}', x).replace('{y}', y);

// bbox = {s,w,n,e}
export function tilesFor(bbox, zmin, zmax, type = 'std') {
  const out = [];
  zmax = Math.min(zmax, (LAYERS[type] || LAYERS.std).maxNative);
  for (let z = zmin; z <= zmax; z++) {
    const x0 = lon2x(bbox.w, z), x1 = lon2x(bbox.e, z);
    const y0 = lat2y(bbox.n, z), y1 = lat2y(bbox.s, z);
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) out.push(tileUrl(z, x, y, type));
  }
  return out;
}

// 中心と半径(km)から範囲を作る
export function bboxAround(lat, lon, km) {
  const dLat = km / 111.32, dLon = km / (111.32 * Math.cos(lat * Math.PI / 180));
  return { s: lat - dLat, n: lat + dLat, w: lon - dLon, e: lon + dLon };
}

export const JAPAN = { s: 24.0, n: 45.8, w: 122.9, e: 146.0 };
export const OVERVIEW = { bbox: JAPAN, zmin: 5, zmax: 8 };
export const MAX_TILES = 6000;

// まとめて保存。onProgress(done,total,bytes)
export async function download(urls, onProgress, signal) {
  const cache = await caches.open(TILE_CACHE);
  let done = 0, bytes = 0, failed = 0, i = 0;
  const worker = async () => {
    while (i < urls.length) {
      if (signal && signal.aborted) return;
      const u = urls[i++];
      try {
        const hit = await cache.match(u);
        if (hit) { bytes += Number(hit.headers.get('content-length')) || 15000; }
        else {
          const r = await fetch(u, { mode: 'cors' });
          if (r.ok) { const b = await r.clone().blob(); bytes += b.size; await cache.put(u, r); }
          else if (r.status !== 404) failed++;
        }
      } catch { failed++; }
      done++;
      onProgress && onProgress(done, urls.length, bytes);
    }
  };
  // 国土地理院のサーバーに負担をかけないよう、同時に4つまで
  await Promise.all([worker(), worker(), worker(), worker()]);
  return { done, bytes, failed };
}

// 範囲の削除（ほかの範囲と重なるタイルは残す）
export async function removeArea(area, others) {
  const keep = new Set(others.flatMap(a => tilesFor(a.bbox, a.zmin, a.zmax, a.type || 'std')));
  const cache = await caches.open(TILE_CACHE);
  for (const u of tilesFor(area.bbox, area.zmin, area.zmax, area.type || 'std')) if (!keep.has(u)) await cache.delete(u);
}

// 保存した範囲（と日本全体の地図）以外のタイル＝地図を見たときに自動で溜まったもの。
// 新しいものから keepBrowse 枚だけ残し、それより古いものを消す
export async function pruneTiles(areas, overviewSaved, keepBrowse = 1500) {
  const keep = new Set(areas.flatMap(a => tilesFor(a.bbox, a.zmin, a.zmax, a.type || 'std')));
  if (overviewSaved) for (const u of tilesFor(OVERVIEW.bbox, OVERVIEW.zmin, OVERVIEW.zmax)) keep.add(u);
  const cache = await caches.open(TILE_CACHE);
  const browse = (await cache.keys()).map(r => r.url).filter(u => !keep.has(u));
  const old = browse.slice(0, Math.max(0, browse.length - keepBrowse)); // keys() は古い順
  for (const u of old) await cache.delete(u);
  return old.length;
}

export async function cachedTileCount() {
  try { const c = await caches.open(TILE_CACHE); return (await c.keys()).length; } catch { return 0; }
}
