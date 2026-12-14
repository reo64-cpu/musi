// 学名を「属名」と「種小名」に分けて入力・保存する
// name_sci（"Rosalia batesi"）はこれまでどおり残し、genus / epithet も一緒に保存する

export function splitSci(sci) {
  const w = String(sci || '').trim().split(/\s+/).filter(Boolean);
  return { genus: w[0] || '', epithet: w.slice(1).join(' ') };
}
// 保存・CSV用：亜属（かっこ書き）は種小名に含めない（Rosalia (Eurybatus) batesi → Rosalia / batesi）
export function sciParts(sci) {
  const p = splitSci(sci);
  return { genus: p.genus, epithet: p.epithet.replace(/\([^)]*\)\s*/g, '').trim() };
}
export const joinSci = (g, e) => [g, e].map(x => String(x || '').trim()).filter(Boolean).join(' ');
const capFirst = s => s ? s[0].toUpperCase() + s.slice(1) : s;

// 保存の直前に呼ぶ：name_sci から genus / epithet を作る（CSVで属名・種小名だけ入っているときは逆に組み立てる）
export function setSciParts(o) {
  if (!o || typeof o !== 'object' || !('name_sci' in o || 'genus' in o)) return o;
  if (!String(o.name_sci || '').trim() && (o.genus || o.epithet)) o.name_sci = joinSci(capFirst(String(o.genus || '').trim()), o.epithet);
  const p = sciParts(o.name_sci);
  o.genus = p.genus; o.epithet = p.epithet;
  return o;
}

// 入力欄（p は id の頭：f / l / g）。name_sci は隠し欄に入り、これまでの処理はそのまま動く
export const sciInputs = p => `<div class="grid2 sci2">
  <div><label class="f" for="${p}-genus">学名：属名</label><input type="text" id="${p}-genus" autocomplete="off" autocapitalize="words" spellcheck="false" placeholder="例：Rosalia"></div>
  <div><label class="f" for="${p}-epithet">学名：種小名</label><input type="text" id="${p}-epithet" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="例：batesi"></div>
</div><input type="hidden" id="${p}-name_sci">`;

// 2つの欄と隠し欄（name_sci）をつなぐ
export function bindSci(p, root = document) {
  const h = root.querySelector(`#${p}-name_sci`), g = root.querySelector(`#${p}-genus`), e = root.querySelector(`#${p}-epithet`);
  if (!h || !g || !e) return;
  const desc = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
  const sync = v => {
    const s = splitSci(v);
    if (joinSci(g.value, e.value) !== joinSci(s.genus, s.epithet)) { g.value = s.genus; e.value = s.epithet; }
  };
  // プログラムから name_sci を入れたとき（候補の選択など）は、2つの欄にも分けて入れる
  Object.defineProperty(h, 'value', { configurable: true, get() { return desc.get.call(h); }, set(v) { desc.set.call(h, v); sync(v); } });
  const fire = t => h.dispatchEvent(new Event(t, { bubbles: true }));
  const push = () => {
    // 属名の欄に「Rosalia batesi」とまとめて入れたり貼り付けたりしたときは、自動で分ける
    if (/\s/.test(g.value.trim())) { const s = splitSci(g.value); g.value = s.genus; if (s.epithet) e.value = joinSci(s.epithet, e.value); e.focus(); }
    if (g.value && g.value[0] !== g.value[0].toUpperCase()) { const pos = g.selectionStart; g.value = capFirst(g.value); try { g.setSelectionRange(pos, pos); } catch {} }
    if (/[A-Z]/.test(e.value[0] || '')) { const pos = e.selectionStart; e.value = e.value[0].toLowerCase() + e.value.slice(1); try { e.setSelectionRange(pos, pos); } catch {} }
    desc.set.call(h, joinSci(g.value, e.value));
    fire('input');
  };
  g.addEventListener('input', push); e.addEventListener('input', push);
  g.addEventListener('change', () => fire('change')); e.addEventListener('change', () => fire('change'));
  sync(h.value);
  return { genus: g, epithet: e };
}
