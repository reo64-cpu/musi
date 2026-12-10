// 地図（国土地理院の地図タイル）を端末に保存する
export const TILE_URL = 'https://cyberjapandata.gsi.go.jp/xyz/std/{z}/{x}/{y}.png';
export const TILE_CACHE = 'tiles-v1';
export const ATTRIBUTION = '<a href="https://maps.gsi.go.jp/development/ichiran.html" target="_blank" rel="noopener">国土地理院</a>';

const lon2x = (lon, z) => Math.floor((lon + 180) / 360 * 2 ** z);
const lat2y = (lat, z) => {
  const r = lat * Math.PI / 180;
  return Math.floor((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * 2 ** z);
};
export const tileUrl = (z, x, y) => TILE_URL.replace('{z}', z).replace('{x}', x).replace('{y}', y);

// bbox = {s,w,n,e}
export function tilesFor(bbox, zmin, zmax) {
  const out = [];
  for (let z = zmin; z <= zmax; z++) {
    const x0 = lon2x(bbox.w, z), x1 = lon2x(bbox.e, z);
    const y0 = lat2y(bbox.n, z), y1 = lat2y(bbox.s, z);
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) out.push(tileUrl(z, x, y));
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
  const keep = new Set(others.flatMap(a => tilesFor(a.bbox, a.zmin, a.zmax)));
  const cache = await caches.open(TILE_CACHE);
  for (const u of tilesFor(area.bbox, area.zmin, area.zmax)) if (!keep.has(u)) await cache.delete(u);
}

export async function cachedTileCount() {
  try { const c = await caches.open(TILE_CACHE); return (await c.keys()).length; } catch { return 0; }
}
