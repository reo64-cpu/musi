// 第3段階：位置を決めるカーソル、コンパス、ピンへの道案内
import { coordText, distance, bearing, dirName, fmtDist } from './format.js';
import { $, esc, S, toast, fmtAcc } from './ui.js';

// ---------- カーソル（地図の中心に十字を出して位置を決める） ----------
let cur = null;
// opts: { title, at:{lat,lon,zoom}, actions:[{label, cls, fn({lat,lon})}], onCancel }
export function startCursor(opts) {
  endCursor(false);
  const m = S.map;
  cur = opts;
  S.fn.show('map');
  m.closePopup();
  document.body.classList.add('cursoring');
  $('#cursor').hidden = false; $('#cursorBar').hidden = false;
  $('#cb-t').textContent = opts.title || '位置を選ぶ';
  const a = $('#cb-a');
  a.innerHTML = `<button type="button" class="btn" data-i="-1">やめる</button>` +
    opts.actions.map((x, i) => `<button type="button" class="btn ${x.cls || ''}" data-i="${i}">${esc(x.label)}</button>`).join('');
  a.querySelectorAll('button').forEach(b => b.onclick = () => {
    const i = +b.dataset.i, c = m.getCenter();
    const p = { lat: +c.lat.toFixed(6), lon: +c.lng.toFixed(6) };
    const o = cur; endCursor(false);
    if (i < 0) { o.onCancel && o.onCancel(); } else o.actions[i].fn(p);
  });
  if (opts.at) m.setView([opts.at.lat, opts.at.lon], opts.at.zoom || Math.max(m.getZoom(), 16));
  setTimeout(() => m.invalidateSize(), 30);
  m.on('move', cursorText); m.on('click', cursorTap);
  cursorText();
}
export function endCursor(cancel = true) {
  if (!cur) return;
  const o = cur; cur = null;
  document.body.classList.remove('cursoring');
  $('#cursor').hidden = true; $('#cursorBar').hidden = true;
  S.map.off('move', cursorText); S.map.off('click', cursorTap);
  if (cancel && o.onCancel) o.onCancel();
}
export const cursorActive = () => !!cur;
// 地図をタップすると、その場所がカーソルの位置になる
function cursorTap(e) { S.map.panTo(e.latlng); }
function cursorText() {
  const c = S.map.getCenter();
  let t = coordText(c.lat, c.lng);
  if (S.pos) t += `　現在地から${fmtDist(distance(S.pos, { lat: c.lat, lon: c.lng }))}`;
  $('#cb-c').textContent = t;
}

// ---------- コンパス ----------
let heading = null, lastEvent = 0, compassOn = false;
const freshHeading = () => (Date.now() - lastEvent < 5000 ? heading : null);
export const getHeading = () => (compassOn ? freshHeading() : null);
function onOrient(e) {
  let h = null;
  if (typeof e.webkitCompassHeading === 'number') h = e.webkitCompassHeading;
  else if (e.absolute && typeof e.alpha === 'number') h = 360 - e.alpha;
  if (h == null) return;
  const ang = (screen.orientation && screen.orientation.angle) || 0;
  heading = (h + ang + 360) % 360; lastEvent = Date.now();
  drawHeading();
}
export async function setCompass(on, quiet) {
  if (on === compassOn) return;
  compassOn = on;
  $('#compassBtn').setAttribute('aria-pressed', on);
  if (on) {
    // 許可を求める（ボタンを押したときだけ。起動時は黙って試す）
    if (!quiet && typeof DeviceOrientationEvent !== 'undefined' && DeviceOrientationEvent.requestPermission) {
      try {
        if (await DeviceOrientationEvent.requestPermission() !== 'granted') {
          compassOn = false; $('#compassBtn').setAttribute('aria-pressed', false);
          toast('方角のセンサーが許可されていません。Chromeの「サイトの設定」で「モーション センサー」を許可してください', null, 8000); return;
        }
      } catch {}
    }
    listenOrient();
    const t0 = Date.now();
    setTimeout(() => { if (compassOn && lastEvent < t0) { $('#hud-head').hidden = false; $('#hud-head').textContent = '向き：この端末では取得できません'; if (!quiet) toast('この端末（ブラウザ）では方角を取得できません。スマホで開くと使えます'); } }, 2500);
  } else {
  }
  S.settings.compass = on; S.fn.saveSettings();
  drawHeading();
}
export function initCompass() {
  $('#compassBtn').onclick = () => setCompass(!compassOn);
  $('#nv-end').onclick = endNav;
  // 現在地の矢印のために、方角はいつも黙って読み取る（Androidでは許可が要らない）
  listenOrient();
  if (S.settings.compass) setCompass(true, true);
}
let listening = false;
function listenOrient() {
  if (listening) return; listening = true;
  window.addEventListener('deviceorientationabsolute', onOrient);
  window.addEventListener('deviceorientation', onOrient);
}
// 矢印が 359°→0° で一回転しないよう、角度を積み上げて回す
let shownDeg = null;
function smoothDeg(h) {
  if (shownDeg == null) return (shownDeg = h);
  const d = ((h - shownDeg) % 360 + 540) % 360 - 180;
  return (shownDeg += d);
}
export function drawMe() {
  const w = document.querySelector('.me-wrap');
  if (!w) return;
  const h = freshHeading();
  w.classList.toggle('has-h', h != null);
  if (h != null) w.querySelector('.me-rot').style.transform = `rotate(${smoothDeg(h)}deg)`;
}
function drawHeading() {
  const h = getHeading();
  const hh = $('#hud-head');
  if (compassOn && h != null) { hh.hidden = false; hh.textContent = `向き：${dirName(h)} ${Math.round(h)}°`; }
  else if (!compassOn) hh.hidden = true;
  // コンパスの針は北を指す
  $('#compassBtn .needle').style.transform = `rotate(${h == null ? 0 : -h}deg)`;
  drawMe();
  drawNav();
}
// 現在地：向きがわかるときは矢印（扇形つき）、わからないときは丸
export const meHtml = '<div class="me-wrap"><div class="me-rot"><div class="me-cone"></div><svg class="me-arrow" viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="17"/><path d="M20 7 29.5 30 20 25 10.5 30z"/></svg></div><div class="me"></div></div>';

// ---------- 道案内 ----------
let nav = null, navLine = null;
// target: {lat, lon, name}
export function startNav(target) {
  nav = target;
  S.fn.show('map');
  S.map.closePopup();
  $('#navBar').hidden = false;
  $('#nv-name').textContent = target.name || '目的地';
  if (!compassOn) setCompass(true, true);
  if (!navLine) navLine = L.polyline([], { color: '#d9822b', weight: 4, dashArray: '8 8', interactive: false }).addTo(S.map);
  const pts = [[target.lat, target.lon]];
  if (S.pos) pts.push([S.pos.lat, S.pos.lon]);
  if (pts.length > 1) S.map.fitBounds(pts, { padding: [80, 80], maxZoom: 17 }); else S.map.setView(pts[0], 16);
  drawNav();
}
export function endNav() {
  nav = null;
  $('#navBar').hidden = true;
  if (navLine) { navLine.remove(); navLine = null; }
}
export function drawNav() {
  if (!nav) return;
  const arrow = $('#nv-arrow');
  if (!S.pos) { $('#nv-dist').textContent = '現在地を取得中…'; $('#nv-note').textContent = coordText(nav.lat, nav.lon); arrow.style.transform = ''; arrow.textContent = '…'; return; }
  const d = distance(S.pos, nav), b = bearing(S.pos, nav), h = getHeading();
  navLine.setLatLngs([[S.pos.lat, S.pos.lon], [nav.lat, nav.lon]]);
  const near = d <= Math.max(15, S.pos.acc || 0);
  arrow.textContent = near ? '◎' : '↑';
  arrow.style.transform = near ? '' : `rotate(${h == null ? b : b - h}deg)`;
  $('#nv-dist').textContent = near ? `到着（約${fmtDist(d)}）` : `${fmtDist(d)}　${dirName(b)}`;
  $('#nv-note').textContent = h == null ? `矢印は北が上の向き・GPSの精度 ${fmtAcc(S.pos.acc)}` : `矢印は進む向き・GPSの精度 ${fmtAcc(S.pos.acc)}`;
}
