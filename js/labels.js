// 標本ラベルのPDFを作る（ブラウザとNodeの両方で使う）
// 文字はフォントの輪郭をそのまま図形としてPDFに描く。
// （PDFライブラリのフォント埋め込みで日本語が欠ける問題を避けるため。印刷は拡大してもくっきりする）
import { dataLabelLines, idLabelLines } from './format.js';

export const DEFAULT_PRESETS = [
  { id: 's', name: '小', w: 16, h: 8, pt: 3.2 },
  { id: 'm', name: '標準', w: 18, h: 9, pt: 3.6 },
  { id: 'l', name: '大', w: 22, h: 11, pt: 4.4 },
];

const MM = 72 / 25.4; // 1mm = 2.8346pt
const LINE = 1.12;    // 行送り（文字サイズに対する倍率）
const PAD_X = 0.5, PAD_Y = 0.35; // ラベル内の余白（mm）

// fontkit のフォントを、幅の計算と輪郭の描画ができる形に包む
export function outlineFont(fk) {
  const upm = fk.unitsPerEm;
  const cache = new Map();
  const glyph = ch => {
    if (!cache.has(ch)) {
      const g = fk.glyphForCodePoint(ch.codePointAt(0));
      cache.set(ch, { adv: g.advanceWidth, cmds: g.path.commands });
    }
    return cache.get(ch);
  };
  const r = v => Math.round(v * 10) / 10;
  return {
    widthOfTextAtSize(t, size) {
      let w = 0; for (const ch of t) w += glyph(ch).adv; return w * size / upm;
    },
    // SVGのパス文字列（フォント単位、y軸は下向き）
    path(t) {
      let pen = 0, d = '';
      for (const ch of t) {
        const g = glyph(ch);
        for (const c of g.cmds) {
          const a = c.args;
          switch (c.command) {
            case 'moveTo': d += `M${r(pen + a[0])} ${r(-a[1])}`; break;
            case 'lineTo': d += `L${r(pen + a[0])} ${r(-a[1])}`; break;
            case 'quadraticCurveTo': d += `Q${r(pen + a[0])} ${r(-a[1])} ${r(pen + a[2])} ${r(-a[3])}`; break;
            case 'bezierCurveTo': d += `C${r(pen + a[0])} ${r(-a[1])} ${r(pen + a[2])} ${r(-a[3])} ${r(pen + a[4])} ${r(-a[5])}`; break;
            case 'closePath': d += 'Z'; break;
          }
        }
        pen += g.adv;
      }
      return d;
    },
    draw(page, t, x, y, size, color) {
      const d = this.path(t);
      if (d) page.drawSvgPath(d, { x, y, scale: size / upm, color, borderWidth: 0 });
    },
  };
}

// 幅に収まるよう1行を2行に分ける（空白の位置を優先）
function wrap2(text, font, size, maxW) {
  if (font.widthOfTextAtSize(text, size) <= maxW) return [text];
  const chars = [...text];
  let cut = 1;
  for (let i = 1; i < chars.length; i++) {
    if (font.widthOfTextAtSize(chars.slice(0, i).join(''), size) <= maxW) cut = i; else break;
  }
  const sp = chars.slice(0, cut + 1).lastIndexOf(' ');
  if (sp > chars.length * 0.25) cut = sp;
  return [chars.slice(0, cut).join('').trim(), chars.slice(cut).join('').trim()];
}

// 1枚分の行を、ラベルに収まる文字サイズにする
function layout(lines, preset) {
  const aw = (preset.w - PAD_X * 2) * MM, ah = (preset.h - PAD_Y * 2) * MM;
  const size = preset.pt;
  const widest = Math.max(...lines.map(l => l.font.widthOfTextAtSize(l.t, size)), 1);
  const k = Math.min(1, aw / widest, ah / (lines.length * size * LINE));
  return { size: size * k, lines, shrunk: k < 0.999 };
}

// 記録の一覧から、印刷するラベル1枚ずつの行データを作る
export function buildItems(records, kind, fonts, preset) {
  const items = [];
  const aw = (preset.w - PAD_X * 2) * MM;
  for (const r of records) {
    const n = Math.max(1, Number(r.label_count) || 1);
    for (let i = 0; i < n; i++) {
      let lines;
      if (kind === 'data') {
        lines = [];
        dataLabelLines(r).forEach((t, j) => {
          if (!t) return;
          if (j === 1) wrap2(t, fonts.jp, preset.pt, aw).forEach(x => lines.push({ t: x, font: fonts.jp }));
          else lines.push({ t, font: fonts.jp });
        });
      } else {
        const no = (r.specimen_nos || [])[i] || '';
        lines = idLabelLines(r, no).map(l => ({ t: l.t, font: l.italic ? fonts.it : fonts.jp }));
      }
      if (lines.length) items.push({ ...layout(lines, preset), id: r.id });
    }
  }
  return items;
}

// PDFを作る
// lib: { PDFLib, fontkit }、fontBytes: { jp, it }（ArrayBuffer か Uint8Array）
export async function makeLabelPdf({ lib, fontBytes, records, kind, preset, border = true, scaleBar = true, title = '' }) {
  const { PDFDocument, rgb } = lib.PDFLib;
  const toU8 = b => b instanceof Uint8Array ? b : new Uint8Array(b);
  const fonts = {
    jp: outlineFont(lib.fontkit.create(toU8(fontBytes.jp))),
    it: outlineFont(lib.fontkit.create(toU8(fontBytes.it))),
  };
  const doc = await PDFDocument.create();
  doc.setTitle(title || 'ラベル');
  const items = buildItems(records, kind, fonts, preset);
  const black = rgb(0, 0, 0), grey = rgb(0.35, 0.35, 0.35);

  const PW = 210 * MM, PH = 297 * MM, M = 10 * MM, GAP = 1 * MM;
  const head = scaleBar ? 9 * MM : 0;
  const lw = preset.w * MM, lh = preset.h * MM;
  const cols = Math.max(1, Math.floor((PW - 2 * M + GAP) / (lw + GAP)));
  const rows = Math.max(1, Math.floor((PH - 2 * M - head + GAP) / (lh + GAP)));
  const per = cols * rows;
  const pages = Math.max(1, Math.ceil(items.length / per));

  for (let pg = 0; pg < pages; pg++) {
    const page = doc.addPage([PW, PH]);
    if (scaleBar) {
      // 印刷の縮尺を確かめる 50mm の目盛り
      const y = PH - M - 3 * MM;
      page.drawLine({ start: { x: M, y }, end: { x: M + 50 * MM, y }, thickness: 0.4, color: black });
      for (let i = 0; i <= 50; i += 5) {
        const t = i % 10 === 0 ? 1.6 : 0.9;
        page.drawLine({ start: { x: M + i * MM, y }, end: { x: M + i * MM, y: y + t * MM }, thickness: 0.3, color: black });
      }
      const txt = `← 50mm（印刷後に定規で確認）　${title}　${preset.name} ${preset.w}×${preset.h}mm ${preset.pt}pt　${pg + 1}/${pages}`;
      fonts.jp.draw(page, txt, M + 52 * MM, y - 0.8 * MM, 6.5, grey);
    }
    items.slice(pg * per, (pg + 1) * per).forEach((it, i) => {
      const c = i % cols, r = Math.floor(i / cols);
      const x = M + c * (lw + GAP);
      const yTop = PH - M - head - r * (lh + GAP);
      if (border) page.drawRectangle({ x, y: yTop - lh, width: lw, height: lh, borderColor: rgb(0.75, 0.75, 0.75), borderWidth: 0.2 });
      const s = it.size, total = it.lines.length * s * LINE;
      let y = yTop - (lh - total) / 2 - s * 0.9;
      for (const l of it.lines) {
        l.font.draw(page, l.t, x + PAD_X * MM, y, s, black);
        y -= s * LINE;
      }
    });
  }
  return { bytes: await doc.save(), count: items.length, pages, shrunk: items.filter(i => i.shrunk).length };
}
