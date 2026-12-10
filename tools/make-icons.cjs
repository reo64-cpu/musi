// アプリのアイコンを作る: node tools/make-icons.cjs
const { chromium } = require('playwright');
const svg = (pad) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
<rect width="512" height="512" fill="#16243f"/>
<g transform="translate(256 ${256 - pad * 0}) scale(${1 - pad / 300})">
<path d="M0-190c-80 0-140 60-140 138C-140 50 0 190 0 190S140 50 140-52C140-130 80-190 0-190z" fill="#fff"/>
<g fill="#1f7fb8">
<ellipse cx="0" cy="-40" rx="46" ry="62"/>
<circle cx="0" cy="-118" r="22"/>
</g>
<g stroke="#1f7fb8" stroke-width="9" stroke-linecap="round" fill="none">
<path d="M-12-136l-34-30M12-136l34-30M-44-60l-40-16M44-60l40-16M-46-26l-44 4M46-26l44 4M-40 6l-36 26M40 6l36 26"/>
</g>
<path d="M0-100v122" stroke="#fff" stroke-width="5"/>
</g></svg>`;
(async () => {
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 512, height: 512 } });
  for (const [name, size, pad] of [['icon-512', 512, 0], ['icon-192', 192, 0], ['icon-maskable-512', 512, 70]]) {
    await p.setViewportSize({ width: size, height: size });
    await p.setContent(`<style>body{margin:0}svg{width:${size}px;height:${size}px;display:block}</style>${svg(pad)}`);
    await p.screenshot({ path: `icons/${name}.png` });
  }
  await b.close();
})();
