// 国土地理院のデータで、座標から地名と標高を調べる（電波があるときだけ）
import { MUNI } from './muni.js';

export async function reverseGeocode(lat, lon) {
  const u = `https://mreversegeocoder.gsi.go.jp/reverse-geocoder/LonLatToAddress?lat=${lat}&lon=${lon}`;
  const r = await fetch(u, { cache: 'no-store' });
  if (!r.ok) throw new Error('地名の取得に失敗しました');
  const j = await r.json();
  const res = j && j.results;
  if (!res) return null; // 海の上など
  const m = MUNI[String(parseInt(res.muniCd, 10))];
  return m ? { prefecture: m[0], city: m[1], hint: res.lv01Nm || '' } : null;
}

export async function elevation(lat, lon) {
  const u = `https://cyberjapandata2.gsi.go.jp/general/dem/scripts/getelevation.php?lon=${lon}&lat=${lat}&outtype=JSON`;
  const r = await fetch(u, { cache: 'no-store' });
  if (!r.ok) throw new Error('標高の取得に失敗しました');
  const j = await r.json();
  const e = Number(j.elevation);
  return Number.isFinite(e) ? Math.round(e) : null;
}

// 地名・標高が未取得の記録を埋める。手で直した値は上書きしない
export async function fillRecord(r) {
  if (r.lat == null || r.lon == null) return false;
  let changed = false;
  if (!r.place_manual || (!r.prefecture && !r.city)) {
    const g = await reverseGeocode(r.lat, r.lon);
    if (g) {
      r.prefecture = g.prefecture; r.city = g.city; r.geo_hint = g.hint; r.place_manual = false; changed = true;
      if (g.hint && (!r.locality || r.locality_auto)) { r.locality = g.hint; r.locality_auto = true; }
    }
  }
  r.geo_checked = `${r.lat},${r.lon}`;
  if (!r.elev_manual) {
    const e = await elevation(r.lat, r.lon);
    if (e != null) { r.elevation_m = e; changed = true; }
  }
  r.geo_pending = false;
  return changed || true;
}
