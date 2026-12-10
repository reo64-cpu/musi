// 写真の縮小
export const HQ = { side: 2560, q: 0.85 };   // 高画質
export const LOW = { side: 1280, q: 0.7 };   // 縮小
export const THUMB = { side: 320, q: 0.7 };  // 一覧・地図用

async function bitmap(src) {
  try { return await createImageBitmap(src, { imageOrientation: 'from-image' }); }
  catch { return await createImageBitmap(src); }
}

export async function resize(src, { side, q }) {
  const bmp = await bitmap(src);
  const k = Math.min(1, side / Math.max(bmp.width, bmp.height));
  const w = Math.round(bmp.width * k), h = Math.round(bmp.height * k);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  c.getContext('2d').drawImage(bmp, 0, 0, w, h);
  bmp.close && bmp.close();
  return await new Promise(res => c.toBlob(res, 'image/jpeg', q));
}

// 保存用の写真データを作る
export async function makePhoto(file, hq, id) {
  const blob = await resize(file, hq ? HQ : LOW);
  const thumb = await resize(blob, THUMB);
  return { id, blob, thumb, hq: !!hq, size: blob.size };
}
