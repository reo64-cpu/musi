// 試し印刷用のラベルPDFを作る: node tools/make-sample-labels.mjs
import * as PDFLib from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { makeLabelPdf, DEFAULT_PRESETS } from '../js/labels.js';

// サンプルの記録（実在の記録ではありません）
const base = { type: '採集', recorder: '桐澤怜央奈', identifier: '桐澤怜央奈', id_year: '2026' };
const records = [
  { ...base, prefecture: '東京都', city: '八王子市', locality: '高尾山 6号路', lat: 35.6251, lon: 139.2437, elevation_m: 598, date: '2026-07-18', method: 'ルッキング', name_ja: 'ルリボシカミキリ', name_sci: 'Rosalia batesi', sex: '♂', label_count: 2, specimen_nos: ['AA-0001', 'AA-0002'] },
  { ...base, prefecture: '長野県', city: '南佐久郡川上村', locality: '金峰山 廻り目平キャンプ場付近の林道', lat: 35.8912, lon: 138.6234, elevation_m: 1580, date: '2026-08-02', method: '灯火', name_ja: 'ミヤマクワガタ', name_sci: 'Lucanus maculifemoratus', sex: '♀', label_count: 1, specimen_nos: ['AA-0003'] },
  { ...base, prefecture: '北海道', city: '札幌市南区', locality: '定山渓', lat: 42.9671, lon: 141.1663, elevation_m: 270, date: '', method: 'FIT', trap_set_date: '2026-07-10', trap_collect_date: '2026-07-17', name_ja: 'オオキノコムシ', name_sci: 'Encaustes cruenta', sex: '不明', label_count: 1, specimen_nos: ['AA-0004'] },
  { ...base, prefecture: '沖縄県', city: '国頭郡国頭村', locality: '与那覇岳', lat: 26.7186, lon: 128.2208, elevation_m: 498, date: '', method: 'ベイトトラップ', trap_set_date: '2026-12-28', trap_collect_date: '2027-01-05', name_ja: 'ヤンバルテナガコガネ', name_sci: 'Cheirotonus jambar', sex: '♂', label_count: 1, specimen_nos: ['AA-0005'] },
];

const fontBytes = {
  jp: await readFile(new URL('../fonts/NotoSansJP-Regular.ttf', import.meta.url)),
  it: await readFile(new URL('../fonts/NotoSerif-Italic.ttf', import.meta.url)),
};
const out = await PDFLib.PDFDocument.create();
for (const preset of DEFAULT_PRESETS) {
  for (const kind of ['data', 'id']) {
    const { bytes } = await makeLabelPdf({ lib: { PDFLib, fontkit }, fontBytes, records, kind, preset, title: kind === 'data' ? 'データラベル（サンプル）' : '同定ラベル（サンプル）' });
    const src = await PDFLib.PDFDocument.load(bytes);
    (await out.copyPages(src, src.getPageIndices())).forEach(p => out.addPage(p));
  }
}
await mkdir(new URL('../out/', import.meta.url), { recursive: true });
const path = new URL('../out/ラベル試し印刷.pdf', import.meta.url);
await writeFile(path, await out.save());
console.log('wrote', path.pathname);
