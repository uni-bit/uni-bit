// Cat's Day — 一軒家と畑と木のある場所で過ごす猫の一日を、ドット絵のアニメーション SVG として描く。
// 使い方: node scripts/cat-day.mjs                 → assets/cat-day.svg
//        node scripts/cat-day.mjs --sheet <path>   → 確認用のスプライト一覧も書き出す
//
// しくみ: 背景や家・木は JS の中で 1 ドットずつ「描画」し、同じ色の連続を矩形にまとめて <path> にする。
// 動くもの（空・太陽・月・雲・猫など）は SMIL アニメーションで動かす。JavaScript は使わない。
import { writeFileSync, mkdirSync } from "node:fs";

/* =========================================================
   基本設定
   ========================================================= */
const S = 4;                          // 1 ドット = 4px
const GW = 200, GH = 86;              // シーンのドット数
const W = GW * S, SCENE_H = GH * S;   // 800 × 344
const BAR_H = 64, H = SCENE_H + BAR_H;
const DUR = 36;                       // 一日 = 36 秒（1 時間 = 1.5 秒）

/* ---------- 数値・色のユーティリティ ---------- */
const fx = (v, d = 3) => +(+v).toFixed(d);
const kt = (h) => fx(h / 24, 5);
const hexRGB = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
const rgbHex = (a) => "#" + a.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("");
const mix = (a, b, t) => { const A = hexRGB(a), B = hexRGB(b); return rgbHex(A.map((v, i) => v + (B[i] - v) * t)); };
const lin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const gam = (c) => 255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * Math.max(0, c) ** (1 / 2.4) - 0.055);
function oklab(c) {
  const [r, g, b] = hexRGB(c).map(lin);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
function unlab([L, a, b]) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return rgbHex([4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s].map(gam));
}
const mixOK = (a, b, t) => { const A = oklab(a), B = oklab(b); return unlab(A.map((v, i) => v + (B[i] - v) * t)); };

/* ---------- 乱数・ノイズ・ディザ ---------- */
function hash(x, y, s = 0) {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(s | 0, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const bayer = (x, y) => (BAYER[((y & 3) << 2) | (x & 3)] + 0.5) / 16;
const smooth = (t) => t * t * (3 - 2 * t);
const vnoise = (x, s = 0) => { const i = Math.floor(x); return hash(i, 0, s) + (hash(i + 1, 0, s) - hash(i, 0, s)) * smooth(x - i); };
function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/* =========================================================
   ラスタ（ドット）キャンバスと SVG への変換
   ========================================================= */
class Cv {
  constructor(w = GW, h = GH) { this.w = w; this.h = h; this.d = new Array(w * h).fill(null); }
  ok(x, y) { return x >= 0 && y >= 0 && x < this.w && y < this.h; }
  set(x, y, c) { x = Math.round(x); y = Math.round(y); if (c && this.ok(x, y)) this.d[y * this.w + x] = c; }
  get(x, y) { x = Math.round(x); y = Math.round(y); return this.ok(x, y) ? this.d[y * this.w + x] : null; }
  rect(x, y, w, h, c) { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.set(x + i, y + j, c); }
  hl(x0, x1, y, c) { for (let x = x0; x <= x1; x++) this.set(x, y, c); }
  vl(x, y0, y1, c) { for (let y = y0; y <= y1; y++) this.set(x, y, c); }
  stamp(rows, pal, ox = 0, oy = 0) { rows.forEach((r, j) => { for (let i = 0; i < r.length; i++) { const c = pal[r[i]]; if (c) this.set(ox + i, oy + j, c); } }); }
  disc(cx, cy, r, c) { for (let y = Math.floor(cy - r); y <= cy + r; y++) for (let x = Math.floor(cx - r); x <= cx + r; x++) if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r) this.set(x, y, c); }
  remap(x, y, map) { const c = this.get(x, y); if (c && map[c]) this.set(x, y, map[c]); }
}

// 同じ色の連続を貪欲に矩形へまとめる
function runsOf(cv) {
  const { w, h, d } = cv, used = new Uint8Array(w * h), out = new Map();
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, c = d[i];
    if (!c || used[i]) continue;
    let x1 = x;
    while (x1 + 1 < w && d[y * w + x1 + 1] === c && !used[y * w + x1 + 1]) x1++;
    let y1 = y;
    grow: while (y1 + 1 < h) {
      for (let k = x; k <= x1; k++) { const j = (y1 + 1) * w + k; if (d[j] !== c || used[j]) break grow; }
      y1++;
    }
    for (let yy = y; yy <= y1; yy++) used.fill(1, yy * w + x, yy * w + x1 + 1);
    if (!out.has(c)) out.set(c, []);
    out.get(c).push([x, y, x1 - x + 1, y1 - y + 1]);
  }
  return out;
}
const mv = (dx, dy) => `${dx}${dy < 0 ? "" : " "}${dy}`;
// 高さ 1 の列は stroke（短く書ける）、それ以外は fill の矩形
function encode(rects, ox = 0, oy = 0) {
  let f = "", s = "", fx0 = 0, fy0 = 0, sx = 0, sy = 0;
  for (let [x, y, w, h] of rects) {
    x += ox; y += oy;
    if (h === 1) { s += s ? `m${mv(x - sx, y - sy)}h${w}` : `M${x} ${y + 0.5}h${w}`; sx = x + w; sy = y; }
    else { f += f ? `m${mv(x - fx0, y - fy0)}` : `M${x} ${y}`; f += `h${w}v${h}h${-w}z`; fx0 = x; fy0 = y; }
  }
  return [f, s];
}
// "#rrggbb" または "#rrggbb/0.3"（不透明度つき）
function svgOf(cv, ox = 0, oy = 0) {
  let fills = "", strokes = "";
  for (const [c, rects] of runsOf(cv)) {
    const [col, op] = c.split("/");
    const [f, s] = encode(rects, ox, oy);
    if (f) fills += `<path fill="${col}"${op ? ` fill-opacity="${op}"` : ""} d="${f}"/>`;
    if (s) strokes += `<path stroke="${col}"${op ? ` stroke-opacity="${op}"` : ""} d="${s}"/>`;
  }
  return fills + (strokes ? `<g fill="none">${strokes}</g>` : "");
}
// 1 色だけの形（クリップ用）
function maskD(cvs) {
  const m = new Cv(GW, GH);
  for (const cv of cvs) cv.d.forEach((c, i) => { if (c) m.d[i] = "#000"; });
  const rects = runsOf(m).get("#000") || [];
  return rects.map(([x, y, w, h]) => `M${x} ${y}h${w}v${h}h${-w}z`).join("");
}

/* =========================================================
   アニメーションのヘルパー
   ========================================================= */
const REP = `dur="${DUR}s" repeatCount="indefinite"`;
// 一日の中のキーフレーム [[時, 値], ...]（0 時と 24 時を含める）
function anim(attr, kf, extra = "") {
  return `<animate attributeName="${attr}" values="${kf.map((k) => k[1]).join(";")}" keyTimes="${kf.map((k) => kt(k[0])).join(";")}" ${REP}${extra}/>`;
}
// 区間 [a,b) の間だけ表示（discrete）
function showDuring(segs) {
  const pts = new Set([0]);
  segs.forEach(([a, b]) => { if (a > 0 && a < 24) pts.add(a); if (b > 0 && b < 24) pts.add(b); });
  const on = (h) => segs.some(([a, b]) => h >= a && h < b);
  const ks = [...pts].sort((a, b) => a - b).filter((h, i, arr) => i === 0 || on(h) !== on(arr[i - 1]));
  return `<animate attributeName="opacity" values="${ks.map((h) => (on(h) ? 1 : 0)).join(";")}" keyTimes="${ks.map(kt).join(";")}" calcMode="discrete" ${REP}/>`;
}
// コマ送り: weights の比で i 番目のコマだけ表示する
function cyc(i, weights, period, begin = 0) {
  const tot = weights.reduce((a, b) => a + b, 0);
  let acc = 0; const st = weights.map((w) => { const v = acc / tot; acc += w; return v; });
  const a = st[i], b = i + 1 < weights.length ? st[i + 1] : 1;
  const vals = [], kts = [];
  if (a === 0) { vals.push(1); kts.push(0); } else { vals.push(0, 1); kts.push(0, a); }
  if (b < 1) { vals.push(0); kts.push(b); }
  return `<animate attributeName="opacity" values="${vals.join(";")}" keyTimes="${kts.map((v) => fx(v, 4)).join(";")}" calcMode="discrete" dur="${period}s"${begin ? ` begin="${fx(begin)}s"` : ""} repeatCount="indefinite"/>`;
}
const flipbook = (list, weights, period, begin = 0) =>
  list.map((s, i) => `<g${i ? ` opacity="0"` : ""}>${s}${cyc(i, weights, period, begin)}</g>`).join("");

/* =========================================================
   パレット（色相をずらした陰影ランプ）
   ========================================================= */
const C = {
  ink: "#2a1b2e",
  // 木材（影は紫寄り、ハイライトは黄寄り）
  wd0: "#3e2430", wd1: "#623a35", wd2: "#8a553c", wd3: "#b2774b", wd4: "#d39c62", wd5: "#eec58a",
  // 外壁の板
  pl0: "#9b7660", pl1: "#c6a37c", pl2: "#e2c494", pl3: "#f3dfb3", pls: "#a88a76",
  // 屋根瓦
  rf0: "#3b1a2d", rf1: "#682338", rf2: "#933043", rf3: "#bf4644", rf4: "#de6b4d", rf5: "#f29a67",
  // 石
  st0: "#3a3650", st1: "#5c5876", st2: "#8783a1", st3: "#b0adc4", st4: "#d8d6e4",
  // 扉・よろい戸
  dr0: "#1c3446", dr1: "#275265", dr2: "#347383", dr3: "#4e999c",
  // ガラス
  gl0: "#3d5d8c", gl1: "#7aaad3", gl2: "#bfe0f2", gl3: "#effaff",
  // 葉
  lf0: "#15302e", lf1: "#1e4a3b", lf2: "#2a6743", lf3: "#3f874a", lf4: "#64aa50", lf5: "#9dce5d", lf6: "#d3ea88",
  // 草地
  gr0: "#2b5737", gr1: "#3c773c", gr2: "#56973f", gr3: "#74b34a", gr4: "#9fce5e",
  // 畑の土
  so0: "#38212a", so1: "#55302a", so2: "#754733", so3: "#966144", so4: "#b8865a",
  // 道
  pa0: "#8a5f47", pa1: "#ab7e5a", pa2: "#c69a6b", pa3: "#ddb886", pa4: "#eed3a2",
  // 遠い山
  mt0: "#5a6694", mt1: "#717fae", mt2: "#8e9dc9", mt3: "#b0bde0", mt4: "#e8eefa",
  // 中景の丘
  hl0: "#3a645f", hl1: "#497862", hl2: "#5c8f66", hl3: "#77a76b",
  // 花・小物
  fr: "#e8465e", fp: "#f58db0", fy: "#ffd447", fw: "#fbf4ee", fb: "#8e8ae8", fo: "#f39a3a",
  gold: "#ffd36b", gold2: "#c98a3a",
};
const DARKER = {
  [C.rf5]: C.rf3, [C.rf4]: C.rf2, [C.rf3]: C.rf2, [C.rf2]: C.rf1, [C.rf1]: C.rf0,
  [C.pl3]: C.pl1, [C.pl2]: C.pl1, [C.pl1]: C.pls, [C.pl0]: C.pls,
  [C.wd5]: C.wd3, [C.wd4]: C.wd2, [C.wd3]: C.wd2, [C.wd2]: C.wd1, [C.wd1]: C.wd0,
  [C.gr4]: C.gr2, [C.gr3]: C.gr1, [C.gr2]: C.gr1, [C.gr1]: C.gr0,
};

/* =========================================================
   背景を描く
   ========================================================= */
// 遠い山並み（左上から光、雪の頂、ふもとは霞む）
function paintMountains(cv) {
  const P = [[-16, 41, 0.85], [12, 31, 0.8], [38, 37, 0.9], [63, 26, 0.72], [90, 35, 0.8], [114, 22, 0.66], [139, 33, 0.8], [160, 29, 0.72], [184, 42, 0.8], [212, 43, 0.7]];
  for (let x = 0; x < GW; x++) {
    const nz = (vnoise(x / 2.5, 5) - 0.5) * 1.6;
    for (let y = 10; y < 58; y++) {
      let own = null, dmin = 1e9;
      for (const p of P) { const d = y - (p[1] + Math.abs(x - p[0]) * p[2] + nz); if (d >= 0 && d < dmin) { dmin = d; own = p; } }
      if (!own) continue;
      const lit = x < own[0] + (y - own[1]) * 0.22 + (vnoise(y / 3, own[0] + 40) - 0.5) * 2.4;
      let c = lit ? C.mt2 : C.mt1;
      if (dmin < 1) c = lit ? C.mt3 : C.mt1;
      if (!lit && hash(x >> 1, y, 4) < 0.06) c = C.mt0;
      if (lit && dmin >= 1 && hash(x, y >> 1, 6) < 0.05) c = C.mt3;
      if (own[1] <= 29) {
        const sd = 2.6 + (31 - own[1]) * 0.42 + (hash(x, 3, 9) - 0.5) * 2.2;
        if (y - own[1] < sd) c = lit ? C.mt4 : C.mt3;
      }
      const hz = (y - 39) / 10;
      if (hz > 0 && bayer(x, y) < hz * 0.75) c = lit ? C.mt3 : C.mt2;
      cv.set(x, y, c);
    }
  }
}

// 中景の丘と遠くの木立
const HTOP = (x) => Math.round(48 + 2.6 * Math.sin(x / 15 + 0.6) + 1.7 * Math.sin(x / 6.4 + 2.2) + (vnoise(x / 3, 21) - 0.5) * 1.2);
function paintHills(cv) {
  for (let x = 0; x < GW; x++) {
    const t = HTOP(x);
    for (let y = t; y < 62; y++) {
      const d = y - t;
      let c = C.hl1;
      if (d === 0) c = C.hl3;
      else if (d === 1) c = bayer(x, y) < 0.5 ? C.hl2 : C.hl1;
      else if (d > 4 && bayer(x, y) < Math.min(0.85, (d - 4) / 5)) c = C.hl0;
      cv.set(x, y, c);
    }
  }
  const R = rng(31);
  for (let x = 1; x < GW; x += 2 + Math.floor(R() * 5)) {
    if (R() < 0.3) continue;
    const t = HTOP(x) + 1, conifer = R() < 0.45, h = conifer ? 5 + Math.floor(R() * 3) : 3 + Math.floor(R() * 2);
    for (let j = 0; j < h; j++) {
      const half = conifer ? Math.min(2, Math.floor((j + 1) / 2)) : (j === 0 || j === h - 1 ? 1 : 2);
      for (let i = -half; i <= half; i++) {
        let c = C.hl1;
        if (i < 0 || (j === 0 && i === 0)) c = C.hl2;
        if (i === half && half > 0) c = C.hl0;
        if (j === h - 1 && !conifer) c = C.hl0;
        cv.set(x + i, t - h + j, c);
      }
    }
  }
}

// 草地
const GTOP = (x) => Math.round(57.5 + 1.3 * Math.sin(x / 19 + 1) + 0.8 * Math.sin(x / 7.1));
function tuft(cv, x, y, r) {
  if (r < 0.5) { cv.set(x, y, C.gr1); cv.set(x + 1, y - 1, C.gr1); cv.set(x + 2, y, C.gr1); }
  else if (r < 0.75) { cv.set(x, y, C.gr1); cv.set(x, y - 1, C.gr3); cv.set(x + 2, y, C.gr1); cv.set(x + 2, y - 1, C.gr3); cv.set(x + 1, y, C.gr1); }
  else if (r < 0.9) { cv.set(x, y, C.gr3); cv.set(x + 1, y - 1, C.gr4); }
  else { cv.set(x, y, C.gr0); cv.set(x + 1, y, C.gr1); cv.set(x + 1, y - 1, C.gr1); cv.set(x + 1, y - 2, C.gr3); }
}
function paintGround(cv) {
  for (let x = 0; x < GW; x++) {
    const t = GTOP(x);
    for (let y = t; y < GH; y++) {
      let c = C.gr2;
      if (y === t) c = C.gr3;
      else if (y <= t + 4) c = bayer(x, y) < (t + 5 - y) / 5 ? C.gr1 : C.gr2;
      const n = vnoise(x / 11 + 40, 77) * 0.6 + vnoise(y / 3 + x / 29, 78) * 0.4;
      if (y > t + 4 && n > 0.62 && bayer(x, y) < (n - 0.62) * 3) c = C.gr3;
      cv.set(x, y, c);
    }
  }
  const R = rng(5);
  for (let i = 0; i < 240; i++) {
    const x = Math.floor(R() * GW), y = Math.floor(61 + R() ** 0.8 * (GH - 61));
    const r = R();
    if (y < GTOP(x) + 3) continue;
    tuft(cv, x, y, r);
  }
}

// 道（手前を横切る土の道）
const PTOP = (x) => Math.round(77 + 0.9 * Math.sin(x / 17 + 0.3) + 0.5 * Math.sin(x / 5.3));
const PBOT = (x) => Math.round(83 + 0.7 * Math.sin(x / 13 + 2) + 0.5 * Math.sin(x / 4.1 + 1));
function paintPath(cv) {
  for (let x = 0; x < GW; x++) {
    const a = PTOP(x), b = PBOT(x);
    for (let y = a; y <= b; y++) {
      let c = C.pa2;
      if (y === a) c = C.pa0; else if (y === a + 1) c = C.pa1; else if (y === b) c = C.pa1;
      const n = hash(x, y, 51);
      if (y > a + 1 && y < b) { if (n < 0.045) c = C.pa3; else if (n < 0.06) c = C.pa1; }
      cv.set(x, y, c);
    }
    if (hash(x, 0, 52) < 0.3) cv.set(x, a, C.gr2);
    if (hash(x, 0, 53) < 0.18) cv.set(x, a + 1, C.gr1);
    if (hash(x, 0, 54) < 0.3) cv.set(x, b, C.gr2);
  }
  const R = rng(9);
  for (let i = 0; i < 18; i++) {
    const x = Math.floor(R() * (GW - 2)), y = PTOP(x) + 2 + Math.floor(R() * 3);
    if (y + 1 >= PBOT(x)) continue;
    cv.set(x, y, C.pa4); cv.set(x + 1, y, C.pa3); cv.set(x, y + 1, C.pa1); cv.set(x + 1, y + 1, C.pa0);
  }
}

function stone(cv, x, y, w, h) {
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    if ((i === 0 || i === w - 1) && (j === 0 || j === h - 1)) continue;
    let c = C.st2;
    if (j === 0 || i === 0) c = C.st3;
    if (j === h - 1 || (i === w - 1 && j > 0)) c = C.st1;
    cv.set(x + i, y + j, c);
  }
  cv.set(x + 1, y, C.st4); cv.set(x + 2, y, C.st4);
  for (let i = 1; i < w - 1; i++) cv.set(x + i, y + h, C.gr1);
}

// 畑（3 本の畝）
const FIELD = { x0: 68, x1: 130, y0: 62, y1: 76 };
function paintField(cv) {
  const { x0, x1, y0, y1 } = FIELD;
  for (let y = y0 - 1; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    if ((x === x0 || x === x1) && (y <= y0 || y === y1)) continue;
    if (y === y0 - 1) { if (hash(x, y, 60) < 0.5) cv.set(x, y, C.gr1); continue; }
    const r = (y - y0) % 5;
    let c = [C.so3, C.so3, C.so2, C.so1, C.so0][r];
    if (r === 1 && bayer(x, y) < 0.5) c = C.so2;
    const n = hash(x, y, 61);
    if (r <= 1 && n < 0.08) c = C.so4;
    else if (r === 2 && n < 0.07) c = C.so1;
    if (y === y1 || x === x0 || x === x1) c = C.so0;
    cv.set(x, y, c);
  }
  for (let x = x0 + 1; x < x1; x++) if (hash(x, 1, 62) < 0.35) cv.set(x, y1 + 1, C.gr1);
}

// 木の柵
function paintFence(cv, xa, xb, top, bot) {
  for (const ry of [top + 2, top + 5]) for (let x = xa; x <= xb + 1; x++) { cv.set(x, ry, C.wd3); cv.set(x, ry + 1, C.wd1); }
  for (let x = xa; x <= xb; x += 8) {
    for (let y = top; y <= bot; y++) { cv.set(x, y, C.wd4); cv.set(x + 1, y, C.wd2); }
    cv.set(x, top, C.wd5); cv.set(x + 1, top, C.wd3);
    cv.set(x, bot + 1, C.gr1); cv.set(x + 1, bot + 1, C.gr0); cv.set(x + 2, bot + 1, C.gr1);
  }
}

/* ---------- 葉のかたまり（クランプ）で木を描く ---------- */
const LEAF = () => [C.lf0, C.lf1, C.lf2, C.lf3, C.lf4, C.lf5];
function clump(cv, cx, cy, r, seed, dark = 0, ramp = LEAF()) {
  for (let y = Math.floor(cy - r - 2); y <= cy + r + 2; y++) for (let x = Math.floor(cx - r - 2); x <= cx + r + 2; x++) {
    const dx = x - cx, dy = (y - cy) * 1.08, d = Math.hypot(dx, dy);
    const ang = Math.atan2(dy, dx);
    const rr = r * (1 + 0.08 * Math.sin(ang * 6 + seed) + 0.05 * Math.sin(ang * 11 + seed * 2.3)) + (hash(x, y, seed) - 0.5) * 1.1;
    if (d > rr) continue;
    const nx = dx / rr, ny = dy / rr, nz = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny));
    let l = (-0.55 * nx - 0.75 * ny) * 0.7 + nz * 0.45 - dark * 0.3;
    l += (hash(x >> 1, y >> 1, seed + 7) - 0.5) * 0.32 + (hash(x, y, seed + 3) - 0.5) * 0.14;
    let i = Math.floor((l + 0.45) * 4.2 + (bayer(x, y) - 0.5) * 0.9);
    i = Math.max(1, Math.min(ramp.length - 1, i));
    if (d > rr - 1.3 && (nx > 0.15 || ny > 0.35)) i = Math.min(i, 1);
    cv.set(x, y, ramp[i]);
  }
}

/* ---------- 家 ---------- */
const DOOR = { x0: 19, x1: 28 };
const WIN = { x0: 37, x1: 54, y0: 45, y1: 56 };
function paintHouse(cv) {
  // 外壁（横板張り）
  for (let y = 41; y <= 61; y++) for (let x = 12; x <= 59; x++) {
    const r = (y - 41) % 3, board = Math.floor((y - 41) / 3);
    let c = r === 0 ? C.pl3 : r === 1 ? C.pl2 : C.pl1;
    if (r < 2 && (x + board * 7) % 17 === 0) c = C.pl0;
    if (r === 1 && hash(x >> 2, y, 71) < 0.1) c = C.pl1;
    if (r === 2 && hash(x, y, 72) < 0.12) c = C.pl0;
    cv.set(x, y, c);
  }
  for (let x = 12; x <= 59; x++) { cv.set(x, 41, C.pls); cv.set(x, 42, cv.get(x, 42) === C.pl3 ? C.pl1 : C.pls); }
  // 柱
  for (let y = 41; y <= 61; y++) { cv.set(10, y, C.wd4); cv.set(11, y, C.wd3); cv.set(60, y, C.wd3); cv.set(61, y, C.wd2); }
  cv.set(10, 41, C.wd2); cv.set(11, 41, C.wd1); cv.set(60, 41, C.wd1); cv.set(61, 41, C.wd0);
  // 基礎（石積み）
  for (let band = 0; band < 2; band++) {
    const y0 = 62 + band * 2, off = band * 3;
    for (let x = 9; x <= 62; x++) {
      const k = (x + off) % 7;
      if (k === 0) { cv.set(x, y0, C.st0); cv.set(x, y0 + 1, C.st0); continue; }
      cv.set(x, y0, k === 1 ? C.st4 : C.st3);
      cv.set(x, y0 + 1, k === 6 ? C.st1 : C.st2);
    }
  }
  // 扉まわり
  for (let y = 46; y <= 61; y++) { cv.set(18, y, C.wd3); cv.set(29, y, C.wd1); }
  for (let x = 17; x <= 30; x++) { cv.set(x, 44, C.wd4); cv.set(x, 45, C.wd2); }
  cv.set(17, 44, C.wd3); cv.set(30, 44, C.wd2);
  for (let y = 46; y <= 61; y++) for (let x = DOOR.x0; x <= DOOR.x1; x++) {
    let c = C.dr2;
    if (x === 22 || x === 25) c = C.dr1;
    if (x === DOOR.x0) c = C.dr3;
    if (x === DOOR.x1) c = C.dr1;
    if (y === 46) c = C.dr0;
    if (y === 61) c = C.dr1;
    cv.set(x, y, c);
  }
  for (let y = 48; y <= 51; y++) for (let x = 21; x <= 26; x++) cv.set(x, y, x === 21 || x === 26 || y === 48 || y === 51 ? C.dr0 : C.gl1);
  cv.set(23, 49, C.dr0); cv.set(24, 49, C.dr0); cv.set(23, 50, C.dr0); cv.set(24, 50, C.dr0);
  cv.set(22, 49, C.gl2); cv.set(25, 49, C.gl2);
  cv.set(27, 55, C.gold); cv.set(27, 56, C.gold2);
  // 踏み石（基礎の前）
  for (let x = 17; x <= 30; x++) { cv.set(x, 62, x === 17 || x === 30 ? C.st2 : C.st4); cv.set(x, 63, C.st3); cv.set(x, 64, C.st2); cv.set(x, 65, C.st1); }
  // ランタン
  cv.set(30, 47, C.ink); cv.set(31, 47, C.ink); cv.set(32, 48, C.ink);
  cv.hl(31, 33, 49, C.ink); cv.set(31, 50, C.ink); cv.set(32, 50, "#6f6982"); cv.set(33, 50, C.ink);
  cv.set(31, 51, C.ink); cv.set(32, 51, "#5d5870"); cv.set(33, 51, C.ink); cv.hl(31, 33, 52, C.ink);
  // よろい戸
  for (const sx of [34, 55]) for (let y = 45; y <= 56; y++) for (let x = sx; x <= sx + 2; x++) {
    const slat = (y - 45) % 2 === 0;
    let c = slat ? C.dr2 : C.dr1;
    if (x === sx && slat) c = C.dr3;
    if (x === sx + 2) c = slat ? C.dr1 : C.dr0;
    if (y === 45 || y === 56) c = C.dr0;
    cv.set(x, y, c);
  }
  // 窓
  const WF = "#f4ecd9", WFs = "#c9b99c", CU = "#e7a0a6", CUs = "#c27786";
  for (let y = WIN.y0; y <= WIN.y1; y++) for (let x = WIN.x0; x <= WIN.x1; x++) {
    const frame = x === WIN.x0 || x === WIN.x1 || y === WIN.y0 || y === WIN.y1 || x === 45 || x === 46 || y === 50;
    if (frame) { cv.set(x, y, x === WIN.x1 || y === WIN.y1 || x === 46 ? WFs : WF); continue; }
    const px0 = x < 45 ? 38 : 47, py0 = y < 50 ? 46 : 51;
    let c = C.gl1;
    if (y === py0) c = C.gl0;
    const k = x - px0 - (y - py0);
    if (k === 2 || k === 3) c = C.gl2;
    if (x === 38 || x === 53) c = y === 55 || y === 49 ? CUs : CU;
    cv.set(x, y, c);
  }
  cv.set(39, 47, C.gl3); cv.set(48, 47, C.gl3);
  // 窓台と花箱
  for (let x = 36; x <= 55; x++) { cv.set(x, 57, C.wd4); cv.set(x, 58, C.wd2); }
  for (let y = 59; y <= 61; y++) for (let x = 37; x <= 54; x++) cv.set(x, y, y === 59 ? C.wd3 : x % 5 === 0 ? C.wd1 : C.wd2);
  for (let x = 38; x <= 53; x++) { if (x % 2 === 0) cv.set(x, 56, C.lf3); cv.set(x, 57, x % 3 === 0 ? C.lf2 : C.lf4); }
  [[38, C.fr], [41, C.fp], [44, C.fy], [47, C.fr], [50, C.fp], [53, C.fy]].forEach(([x, c]) => { cv.set(x, 55, c); cv.set(x + 1, 56, c); cv.set(x, 56, mix(c, "#ffffff", 0.35)); });
  // 屋根（瓦）
  const EAVE = 40, TOP = 24;
  const left = (y) => 6 + Math.round((EAVE - y) * 0.5), right = (y) => 65 - Math.round((EAVE - y) * 0.5);
  for (let y = TOP; y <= EAVE; y++) {
    const a = left(y), b = right(y), k = Math.floor((EAVE - y) / 3), r = (EAVE - y) % 3;
    for (let x = a; x <= b; x++) {
      const j = (x + k * 2) % 5, sh = (x - a) / (b - a);
      let c;
      if (r === 0) c = j === 0 ? C.rf0 : C.rf1;
      else if (r === 1) c = j === 0 ? C.rf1 : C.rf3;
      else c = j === 0 ? C.rf2 : j === 1 ? C.rf5 : C.rf4;
      if (c === C.rf5 && sh > 0.62) c = C.rf4;
      if (c === C.rf4 && sh > 0.85) c = C.rf3;
      if (c === C.rf3 && sh > 0.8 && hash(x, y, 81) < 0.5) c = C.rf2;
      cv.set(x, y, c);
    }
    cv.set(a, y, C.rf0); cv.set(b, y, C.rf0);
  }
  for (let x = 15; x <= 56; x++) { cv.set(x, 22, x % 4 === 1 ? C.rf4 : C.rf5); cv.set(x, 23, C.rf2); }
  cv.set(14, 23, C.rf0); cv.set(57, 23, C.rf0); cv.set(14, 22, C.rf0); cv.set(57, 22, C.rf0);
  for (let x = 15; x <= 56; x++) cv.set(x, 21, C.rf0);
  // 煙突
  for (let y = 25; y <= 32; y++) for (let x = 53; x <= 55; x++) cv.remap(x, y, DARKER);
  for (let y = 15; y <= 30; y++) for (let x = 47; x <= 52; x++) {
    let c = C.st2;
    const row = Math.floor((y - 15) / 3);
    if ((y - 15) % 3 === 2) c = C.st1;
    else if ((x + (row % 2) * 2) % 4 === 0) c = C.st1;
    if (x === 47 && c !== C.st1) c = C.st3;
    if (x === 52) c = C.st0;
    cv.set(x, y, c);
  }
  for (let x = 46; x <= 53; x++) { cv.set(x, 13, x === 46 ? C.st3 : C.st4); cv.set(x, 14, C.st1); }
  cv.set(53, 13, C.st2); cv.set(53, 14, C.st0);
}

/* ---------- 大きな木・切り株・茂み ---------- */
const TREE = { x: 152, base: 70 };
function paintBigTree(cv) {
  const { x: tx, base } = TREE;
  for (let y = 42; y <= base; y++) {
    const t = (y - 42) / (base - 42);
    let half = 2.6 + t * 1.3;
    if (y >= base - 2) half += (y - (base - 3)) * 1.4;
    const a = Math.round(tx - half), b = Math.round(tx + half);
    for (let x = a; x <= b; x++) {
      const u = (x - a) / Math.max(1, b - a);
      let c = u < 0.15 ? C.wd4 : u < 0.35 ? C.wd3 : u < 0.7 ? C.wd2 : C.wd1;
      if (u > 0.2 && u < 0.85 && hash(x, y >> 1, 91) < 0.2) c = C.wd1;
      if (u > 0.88) c = C.wd0;
      cv.set(x, y, c);
    }
  }
  // 枝
  const branch = (x0, y0, x1, y1) => { const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)); for (let i = 0; i <= n; i++) { const x = Math.round(x0 + ((x1 - x0) * i) / n), y = Math.round(y0 + ((y1 - y0) * i) / n); cv.set(x, y, C.wd2); cv.set(x + 1, y, C.wd1); } };
  branch(151, 46, 140, 36); branch(153, 46, 165, 35); branch(152, 44, 151, 30);
  const clumps = [[152, 29, 15, 0.25], [139, 35, 10, 0.15], [165, 34, 11, 0.15], [145, 21, 10, 0.05], [160, 20, 10, 0.05], [152, 13, 8, 0], [135, 43, 7, 0.1], [170, 43, 7, 0.1], [151, 44, 9, 0.05], [143, 40, 7, 0], [161, 41, 7, 0]];
  for (const [cx, cy, r, dk] of clumps) clump(cv, cx, cy, r, cx * 7 + cy, dk);
  for (let y = 44; y <= 52; y++) for (let x = 147; x <= 157; x++) { const c = cv.get(x, y); if (c === C.wd4 || c === C.wd3) cv.set(x, y, C.wd2); else if (c === C.wd2) cv.set(x, y, C.wd1); }
}
function paintStump(cv, cx, top) {
  const a = cx - 6, b = cx + 5;
  for (let y = top + 1; y <= top + 6; y++) for (let x = a; x <= b; x++) {
    const u = (x - a) / (b - a);
    let c = u < 0.25 ? C.wd3 : u < 0.7 ? C.wd2 : C.wd1;
    if ((x - a) % 3 === 2 && u > 0.15 && u < 0.9) c = C.wd1;
    if (y === top + 1) c = u < 0.5 ? C.wd2 : C.wd1;
    cv.set(x, y, c);
  }
  cv.set(a - 1, top + 6, C.wd2); cv.set(a - 2, top + 6, C.wd1); cv.set(b + 1, top + 6, C.wd1); cv.set(b + 2, top + 6, C.wd0);
  cv.set(a - 1, top + 5, C.wd3); cv.set(b + 1, top + 5, C.wd1);
  for (let x = a; x <= b; x++) cv.set(x, top, C.wd5);
  for (let x = a + 1; x < b; x++) cv.set(x, top - 1, x === a + 1 || x === b - 1 ? C.wd4 : C.wd5);
  [cx - 3, cx - 2, cx + 1, cx + 2].forEach((x) => cv.set(x, top, C.wd4));
  cv.set(cx - 1, top - 1, C.wd4); cv.set(cx, top - 1, C.wd4);
  for (let x = a - 2; x <= b + 2; x++) cv.set(x, top + 7, C.gr1);
}
function flower(cv, x, y, c, stem = true) {
  cv.set(x, y, c);
  if (stem) cv.set(x, y + 1, C.gr1);
}
function bigFlower(cv, x, y, c) {
  cv.set(x, y - 1, c); cv.set(x - 1, y, c); cv.set(x + 1, y, c); cv.set(x, y + 1, mix(c, "#000000", 0.2)); cv.set(x, y, C.fy);
  cv.set(x, y + 2, C.gr0);
}

/* ---------- 食器 ---------- */
const BOWL = { x: 44, y: 66 };
function paintBowl(cv) {
  const { x, y } = BOWL;
  cv.hl(x, x + 6, y, "#a6c8ee"); cv.set(x, y, "#6f94c9"); cv.set(x + 6, y, "#6f94c9");
  cv.hl(x + 1, x + 5, y, "#28304f");
  cv.hl(x, x + 6, y + 1, "#4b7cc4"); cv.set(x + 1, y + 1, "#8fb8e8");
  cv.hl(x + 1, x + 5, y + 2, "#33579a");
  cv.hl(x, x + 6, y + 3, "#2f5a38");
}

/* =========================================================
   静止レイヤーを組み立てる
   ========================================================= */
const MT = new Cv(), BG = new Cv(), OBJ = new Cv(), FG = new Cv(), FP = new Cv();
paintMountains(MT);
paintHills(BG);
// 遠景の木（丘の上）
clump(BG, 96, 53, 4, 3, 0.2, [C.hl0, C.hl0, C.hl1, C.hl2, C.hl3, C.hl3]);
clump(BG, 103, 55, 3, 4, 0.2, [C.hl0, C.hl0, C.hl1, C.hl2, C.hl3, C.hl3]);
clump(BG, 188, 54, 4, 5, 0.2, [C.hl0, C.hl0, C.hl1, C.hl2, C.hl3, C.hl3]);
paintGround(BG);
paintField(BG);
paintPath(BG);
stone(BG, 20, 69, 8, 3); stone(BG, 22, 73, 8, 3);
for (let x = 18; x <= 29; x++) { BG.set(x, 66, x % 2 ? "#b5523f" : "#c9694a"); BG.set(x, 67, "#8f3d36"); if (x % 2 === 0) BG.set(x, 68, "#d8a46a"); }
// 地面の花
const R0 = rng(17);
for (let i = 0; i < 26; i++) {
  const x = Math.floor(R0() * GW), y = 62 + Math.floor(R0() * 22);
  const c = BG.get(x, y), c2 = BG.get(x, y + 1);
  if (![C.gr1, C.gr2, C.gr3].includes(c) || ![C.gr1, C.gr2, C.gr3].includes(c2)) continue;
  if (x > 60 && x < 70 && y < 70) continue;
  flower(BG, x, y, [C.fw, C.fy, C.fw, C.fp, C.fb][i % 5]);
}

// 物（家・木・柵など）
clump(OBJ, 1, 33, 11, 11, 0.1); clump(OBJ, -4, 43, 9, 12, 0.2); clump(OBJ, 8, 26, 7, 13, 0);
paintFence(OBJ, 66, 132, 54, 61);
paintHouse(OBJ);
paintBowl(FP);
paintBigTree(OBJ);
paintStump(OBJ, 186, 74);
clump(OBJ, 197, 71, 6, 21, 0.1); clump(OBJ, 4, 62, 5, 22, 0.15);
[[138, 72, C.fy], [142, 73, C.fw], [160, 72, C.fy], [164, 74, C.fw], [176, 79, C.fb], [194, 80, C.fw], [14, 68, C.fp], [10, 70, C.fw]].forEach(([x, y, c]) => flower(OBJ, x, y, c));
[[33, 68, C.fp], [61, 69, C.fy], [134, 76, C.fr], [170, 76, C.fp]].forEach(([x, y, c]) => bigFlower(OBJ, x, y, c));

// 手前の草（猫より手前）
for (let x = 0; x < GW; x++) {
  const top = 84 + (hash(x, 5, 101) < 0.4 ? -1 : 0) + (hash(x, 6, 102) < 0.12 ? -1 : 0);
  for (let y = top; y < GH; y++) FG.set(x, y, y === top ? (hash(x, y, 103) < 0.5 ? C.gr3 : C.gr2) : C.gr1);
  if (hash(x, 7, 104) < 0.08) FG.set(x, top - 1, C.gr4);
}
[[7, C.fw], [31, C.fy], [88, C.fw], [121, C.fp], [158, C.fw], [182, C.fy]].forEach(([x, c]) => FG.set(x, 82, c));

// 地上（空以外）のシルエット: 夜や夕方の色かぶりはこの形にだけかける
const LAND_D = maskD([BG, OBJ, FG, FP]);
const MT_D = maskD([MT]);
const landTop = Array.from({ length: GW }, (_, x) => { for (let y = 0; y < GH; y++) if (MT.get(x, y) || BG.get(x, y) || OBJ.get(x, y)) return y; return GH; });

/* =========================================================
   スプライト（文字の格子 → <defs> の <g>）
   ========================================================= */
const DEFS = [];
const SPR = {};
function defSprite(id, rows, pal, ax, ay) {
  const h = rows.length, w = Math.max(...rows.map((r) => r.length));
  if (ax === undefined) ax = Math.floor(w / 2);
  if (ay === undefined) ay = h;
  const cv = new Cv(w, h); cv.stamp(rows, pal);
  DEFS.push(`<g id="${id}">${svgOf(cv, -ax, -ay)}</g>`);
  SPR[id] = { w, h, ax, ay };
}
const use = (id, x = 0, y = 0, flip = false) =>
  flip ? `<use href="#${id}" transform="translate(${x} ${y}) scale(-1 1)"/>` : `<use href="#${id}"${x || y ? ` x="${x}" y="${y}"` : ""}/>`;

const grid = (w, h) => Array.from({ length: h }, () => Array(w).fill("."));
function put(g, rows, ox = 0, oy = 0) { rows.forEach((r, j) => { for (let i = 0; i < r.length; i++) if (r[i] !== "." && g[oy + j] && ox + i >= 0 && ox + i < g[0].length) g[oy + j][ox + i] = r[i]; }); return g; }
const rowsOf = (g) => g.map((r) => r.join(""));
// 1 ドットの輪郭線を自動で付ける（4 近傍）
function outline(rows, ch = "K") {
  const h = rows.length, w = Math.max(...rows.map((r) => r.length));
  const g = put(grid(w + 2, h + 2), rows, 1, 1);
  const filled = (x, y) => y >= 0 && y < h + 2 && x >= 0 && x < w + 2 && g[y][x] !== "." && g[y][x] !== "*";
  for (let y = 0; y < h + 2; y++) for (let x = 0; x < w + 2; x++)
    if (g[y][x] === "." && (filled(x - 1, y) || filled(x + 1, y) || filled(x, y - 1) || filled(x, y + 1))) g[y][x] = "*";
  return g.map((r) => r.join("").replace(/\*/g, ch));
}

/* ---------- 猫（茶トラ、右向きで描いて左向きは反転） ---------- */
const CATP = { K: "#3b1f2b", o: "#ef8f45", h: "#fbbb6c", d: "#cf6539", D: "#a5452d", w: "#fff4e4", v: "#dcc6c8", p: "#f48d9c", e: "#26152b" };
const HEAD = [
  ".o....o.",
  "opo..opo",
  "hhoDoDoo",
  "hheooeoo",
  "hoeooeoo",
  "ooowpwoo",
  "dowwwwwo",
  ".dwwwwd.",
];
const HEAD_BLINK = HEAD.map((r, i) => (i === 3 ? "hhoooooo" : r));
const HEAD_SHUT = HEAD.map((r, i) => (i === 3 ? "hhoooooo" : i === 4 ? "heeooeeo" : r));
const WALK_BODY = [
  "..........",
  ".o........",
  "D.........",
  "o.........",
  ".o.hhhhhhh",
  ".ooDoDoDoo",
  ".ooooooooo",
  "..dooooooow",
  "..ddddddddw",
];
function catWalk(f, stride = 2, head = HEAD) {
  const g = grid(18, 12);
  put(g, WALK_BODY);
  const LEGS = [["FB", 5, 0, "d", "v"], ["FF", 8, 2, "d", "v"], ["NB", 3, 2, "o", "w"], ["NF", 10, 0, "o", "w"]];
  for (const [, a, p0, leg, paw] of LEGS) {
    const ph = (f + p0) % 4, dx = [stride, 0, -stride, 0][ph];
    g[9][a] = leg;
    if (ph === 3) g[10][a] = paw;
    else { g[10][a + Math.round(dx / 2)] = leg; g[11][a + dx] = paw; }
  }
  put(g, head, 10, 0);
  return outline(rowsOf(g));
}
function catEat(f) {
  const g = grid(18, 12);
  put(g, WALK_BODY);
  for (const [a, leg, paw] of [[5, "d", "v"], [8, "d", "v"], [3, "o", "w"], [10, "o", "w"]]) { g[9][a] = leg; g[10][a] = leg; g[11][a] = paw; }
  put(g, HEAD_SHUT, 10, 3 + f);
  return outline(rowsOf(g));
}
const SIT_BODY = [
  "..hh........",
  ".hhoo.......",
  ".hoDoowwwo..",
  "hooDoowwwo..",
  "hoooooowwo..",
  "ooDooooowo..",
  "ooooddwvwo..",
  ".ddddwvwvwoo",
];
function catSit(head = HEAD, tail = 0) {
  const g = grid(12, 14);
  put(g, SIT_BODY, 0, 6);
  if (tail) { g[13][10] = "."; g[13][11] = "."; g[12][10] = "o"; g[11][11] = "D"; g[13][10] = "o"; }
  put(g, head, 3, 0);
  return outline(rowsOf(g));
}
function catGroom(f) {
  const g = grid(12, 14);
  put(g, SIT_BODY, 0, 6);
  put(g, HEAD_SHUT, 3, 1);
  const paw = f ? [[9, 9], [9, 8], [10, 7]] : [[9, 9], [10, 8], [10, 7]];
  paw.forEach(([x, y], i) => (g[y][x] = i === paw.length - 1 ? "w" : "o"));
  return outline(rowsOf(g));
}
const HEAD_SLEEP = [
  ".o...o.",
  "opo.opo",
  "hhooooo",
  "heeoeeo",
  "ooowpwo",
  "dowwwwo",
  ".wwvww.",
];
// 丸くなって眠る（f=1 で息を吸って背中が上がる）
function catSleep(f) {
  const g = grid(19, 10);
  const ry = f ? 7.4 : 6.6;
  for (let y = 0; y < 10; y++) for (let x = 0; x < 15; x++) {
    const nx = (x - 7.2) / 7.7, ny = (y - 9.6) / ry, e = nx * nx + ny * ny;
    if (e > 1) continue;
    let c = "o";
    if (e > 0.55 && nx < 0.25 && ny < -0.35) c = "h";
    if (y >= 9 || (nx > 0.5 && ny > -0.75)) c = "d";
    for (const sx of [3.5, 6.5, 9.5]) if (Math.abs(x - (sx - ny * 2.2)) < 0.55 && ny < -0.3 && ny > -0.9) c = "D";
    g[y][x] = c;
  }
  // しっぽ（体の前を回って顔の下へ）
  for (let x = 1; x <= 11; x++) g[9][x] = x === 4 || x === 7 ? "D" : "o";
  g[8][0] = "o"; g[9][0] = "d";
  put(g, HEAD_SLEEP, 11, 3);
  g[9][11] = "w"; g[9][10] = "w";
  return outline(rowsOf(g));
}
const STRETCH = [
  "o..................",
  "o..................",
  ".o.................",
  ".hhhh..............",
  ".oDoDoh............",
  ".ooooooohh.........",
  ".dooooooooohh......",
  "..o.dddoooooooo....",
  "..o....ddddooooo...",
  "..o........ddwwwwww",
  "..w................",
];
function catStretch() {
  const g = put(grid(20, 11), STRETCH);
  put(g, HEAD_SHUT, 12, 1);
  return outline(rowsOf(g));
}
// 跳びかかる（前足を前へ、後ろ足を後ろへ伸ばす）
function catJump() {
  const g = grid(20, 12);
  put(g, WALK_BODY, 1, 0);
  g[1][2] = "."; g[2][1] = "."; g[3][1] = ".";
  [[1, 5], [0, 4], [0, 3], [1, 2]].forEach(([x, y], i) => (g[y][x] = i === 3 ? "D" : "o"));
  // 前足（右前方へ）
  [[11, 9, "d"], [12, 9, "d"], [13, 9, "v"], [12, 8, "o"], [13, 8, "o"], [14, 8, "o"], [15, 8, "w"]].forEach(([x, y, c]) => (g[y][x] = c));
  // 後ろ足（左後方へ）
  [[5, 9, "d"], [4, 10, "d"], [3, 10, "v"], [4, 9, "o"], [3, 9, "o"], [2, 10, "o"], [1, 10, "w"]].forEach(([x, y, c]) => (g[y][x] = c));
  put(g, HEAD, 11, 0);
  return outline(rowsOf(g));
}

const WALK = [0, 1, 2, 3].map((f) => { defSprite(`cw${f}`, catWalk(f), CATP); return `cw${f}`; });
const TROT = [0, 1, 2, 3].map((f) => { defSprite(`ct${f}`, catWalk(f, 3), CATP); return `ct${f}`; });
defSprite("cs", catSit(), CATP);
defSprite("csb", catSit(HEAD_BLINK), CATP);
defSprite("cst", catSit(HEAD, 1), CATP);
defSprite("cz0", catSleep(0), CATP);
defSprite("cz1", catSleep(1), CATP);
defSprite("cx", catStretch(), CATP);
defSprite("ce0", catEat(0), CATP);
defSprite("ce1", catEat(1), CATP);
defSprite("cg0", catGroom(0), CATP);
defSprite("cg1", catGroom(1), CATP);
defSprite("cj", catJump(), CATP);

/* ---------- 作物 ---------- */
const CROPP = { a: C.wd3, A: C.wd1, g: C.lf4, G: C.lf2, l: C.lf5, r: "#e2412f", R: "#ff8a5c", o: "#f08a24", O: "#ffb456", d: "#b85a1e", h: "#b9e08f", H: "#dcf2b4", w: "#f3fbe0" };
const TOMATO = [
  "...a...",
  "..gag..",
  ".gGagl.",
  "grRGgg.",
  ".rrag.g",
  "..GaGrR",
  ".lgagrr",
  "gGRraG.",
  ".grrA..",
  "..gaG..",
  "...a...",
  "...A...",
];
const sway = (rows, n) => rows.map((r, i) => (i < n ? "." + r.slice(0, -1) : r));
defSprite("tm0", TOMATO, CROPP, 3, 12);
defSprite("tm1", sway(TOMATO, 5), CROPP, 3, 12);
const CARROT = ["l.g.l", ".gGg.", "g.G.g", "..G..", ".oOo.", ".dod."];
defSprite("ca0", CARROT, CROPP, 2, 6);
defSprite("ca1", sway(CARROT, 3), CROPP, 2, 6);
const CABBAGE = [".GgggG.", "GghHhgG", "gHhwhHg", "GghHhgG", ".GGgGG."];

/* ---------- 小さな生き物・小物 ---------- */
defSprite("bf0", ["gw.wg", "wwkww", ".w.w."], { w: "#fffdf2", g: "#55506e", k: "#3a3550" }, 2, 2);
defSprite("bf1", [".w.w.", ".wkw.", "..k.."], { w: "#f2eee4", k: "#3a3550" }, 2, 2);
defSprite("bd0", ["k...k", ".k.k.", "..k.."], { k: "#2e2a40" }, 2, 1);
defSprite("bd1", [".....", "kk.kk", "..k.."], { k: "#2e2a40" }, 2, 1);
const dropShadow = (rows) => { const g = grid(rows[0].length + 1, rows.length + 1); put(g, rows.map((r) => r.replace(/w/g, "s")), 1, 1); return rowsOf(put(g, rows)); };
defSprite("zz", dropShadow(["wwww", "..w.", ".w..", "wwww"]), { s: "#4a4278", w: "#f4f1ff" }, 2, 4);
defSprite("zs", dropShadow(["www", ".w.", "www"]), { s: "#4a4278", w: "#f4f1ff" }, 1, 3);
defSprite("food0", [".bcb.", "cbcbc"], { b: "#9a5a32", c: "#c98a4e" }, 0, 0);
defSprite("food1", ["..c..", ".bcb."], { b: "#9a5a32", c: "#c98a4e" }, 0, 0);

/* =========================================================
   空（帯状のグラデーション＋ディザ、色は時刻で変化）
   ========================================================= */
const SKY_KEYS = [
  [0, ["#0b0d26", "#151a3e", "#2a3466"]],
  [4.4, ["#0b0d26", "#151a3e", "#2a3466"]],
  [5.2, ["#13163a", "#2b2a5c", "#6c4a82"]],
  [5.9, ["#35447f", "#7f65a4", "#f6a487"]],
  [6.6, ["#5b90d6", "#a3bde3", "#ffd6a6"]],
  [7.6, ["#4a97e4", "#86bff0", "#cfe9f3"]],
  [12, ["#3d8de2", "#72b6ef", "#c2e5f6"]],
  [16, ["#4a90db", "#86bce9", "#dcebea"]],
  [17.2, ["#4c78c2", "#b6a4c4", "#ffcf96"]],
  [18, ["#363b84", "#b05f98", "#ff9a5c"]],
  [18.7, ["#1f1d4f", "#563775", "#c25e78"]],
  [19.5, ["#10133a", "#24285c", "#474882"]],
  [20.6, ["#0b0d26", "#151a3e", "#2a3466"]],
  [24, ["#0b0d26", "#151a3e", "#2a3466"]],
];
const skyCol = (stops, t) => (t < 0.5 ? mixOK(stops[0], stops[1], t * 2) : mixOK(stops[1], stops[2], (t - 0.5) * 2));
const SKY_Y = [0, 7, 13, 18, 23, 27, 31, 35, 39, 43, 47, 60];
function skyLayer() {
  const bandT = SKY_Y.slice(0, -1).map((y, i) => Math.min(1, (y + SKY_Y[i + 1]) / 2 / 47));
  const colsAt = (i) => SKY_KEYS.map(([h, st]) => [h, skyCol(st, bandT[i])]);
  let s = "";
  for (let i = 0; i < bandT.length; i++)
    s += `<rect y="${SKY_Y[i]}" width="${GW}" height="${SKY_Y[i + 1] - SKY_Y[i]}">${anim("fill", colsAt(i))}</rect>`;
  // 帯の境目は市松模様で溶かす
  for (let i = 1; i < bandT.length; i++) {
    const b = SKY_Y[i];
    s += `<path d="M0 ${b - 0.5}h${GW}" stroke-dasharray="1 1">${anim("stroke", colsAt(i))}</path>`;
    s += `<path d="M1 ${b + 0.5}h${GW}" stroke-dasharray="1 1">${anim("stroke", colsAt(i - 1))}</path>`;
  }
  return s;
}
const skyMid = (h) => {
  let i = 0; while (SKY_KEYS[i + 1][0] <= h && i < SKY_KEYS.length - 2) i++;
  const [h0, a] = SKY_KEYS[i], [h1, b] = SKY_KEYS[i + 1];
  return mixOK(skyCol(a, 0.45), skyCol(b, 0.45), (h - h0) / (h1 - h0));
};

/* ---------- 色かぶり（夜の暗さ・朝焼け・夕焼け） ---------- */
const NIGHT_C = "#0c1034";
const NIGHT_A = [[0, 0.64], [4.4, 0.64], [5.2, 0.52], [5.9, 0.3], [6.6, 0.1], [7.3, 0], [17.4, 0], [18.1, 0.16], [18.7, 0.34], [19.4, 0.52], [20.4, 0.64], [24, 0.64]];
const WARM = [[0, "#3a2a6a", 0], [4.6, "#3a2a6a", 0], [5.3, "#5a3a7a", 0.2], [5.9, "#ff8466", 0.24], [6.6, "#ffc27a", 0.14], [7.4, "#ffd08a", 0], [16.4, "#ffd08a", 0], [17.2, "#ffb860", 0.12], [18, "#ff7448", 0.26], [18.7, "#b8487a", 0.24], [19.4, "#3a2a6a", 0.12], [20.4, "#3a2a6a", 0], [24, "#3a2a6a", 0]];
const interp = (kf, h, idx = 1) => {
  let i = 0; while (i < kf.length - 2 && kf[i + 1][0] <= h) i++;
  const a = kf[i], b = kf[i + 1], t = (h - a[0]) / (b[0] - a[0] || 1);
  return typeof a[idx] === "string" ? mix(a[idx], b[idx], t) : a[idx] + (b[idx] - a[idx]) * t;
};
// 地上の色を時刻 h の光で染めた色
const tintAt = (c, h, k = 1) => mix(mix(c, interp(WARM, h, 1), Math.min(1, interp(WARM, h, 2) * k)), NIGHT_C, Math.min(1, interp(NIGHT_A, h) * k));
const TINT_HOURS = [0, 4.4, 5.2, 5.9, 6.6, 7.4, 16.4, 17.2, 18, 18.7, 19.4, 20.4, 24];
const tintKF = (c, k = 1) => TINT_HOURS.map((h) => [h, tintAt(c, h, k)]);

/* ---------- 太陽・月・星 ---------- */
function sunSprite(core, body, rim, halo) {
  const cv = new Cv(21, 21);
  for (let y = 0; y < 21; y++) for (let x = 0; x < 21; x++) {
    const d = Math.hypot(x - 10, y - 10);
    if (d <= 4.6) cv.set(x, y, Math.hypot(x - 9, y - 9) < 2.2 ? core : d > 3.7 ? rim : body);
    else if (d <= 6.6 && (d <= 5.6 || bayer(x, y) < 0.5)) cv.set(x, y, `${halo}/0.35`);
    else if (d <= 9.2 && bayer(x, y) < 0.3) cv.set(x, y, `${halo}/0.22`);
  }
  return svgOf(cv, -10, -10);
}
function moonSprite() {
  const cv = new Cv(17, 17);
  for (let y = 0; y < 17; y++) for (let x = 0; x < 17; x++) {
    const d = Math.hypot(x - 8, y - 8);
    if (d <= 3.6) cv.set(x, y, Math.hypot(x - 9.5, y - 6.5) < 4 ? "#fbf6dc" : "#d9d2b4");
    else if (d <= 5.2 && bayer(x, y) < 0.5) cv.set(x, y, "#cfd8ff/0.25");
    else if (d <= 7.6 && bayer(x, y) < 0.22) cv.set(x, y, "#cfd8ff/0.16");
  }
  cv.set(7, 8, "#c9c0a2"); cv.set(8, 10, "#c9c0a2"); cv.set(10, 9, "#e3dcbd"); cv.set(6, 7, "#d9d2b4");
  return svgOf(cv, -8, -8);
}
function celestial() {
  // 太陽は家と大きな木のあいだの山から昇り、右の低い丘へ沈む
  const sunPath = "M66 58C78 -8 166 -8 196 68";
  const moonPath = "M72 56C84 -2 168 -2 198 64";
  const sun = `<g><animateMotion path="${sunPath}" keyPoints="0;0;0.13;0.5;0.86;1;1" keyTimes="0;${kt(5.4)};${kt(6.4)};${kt(12)};${kt(17.4)};${kt(18.7)};1" calcMode="linear" ${REP}/>
${sunSprite("#fff6c8", "#ffd45c", "#ffb03b", "#ffe9a0")}
<g opacity="0">${anim("opacity", [[0, 1], [5.3, 1], [6.3, 1], [7.4, 0], [16.6, 0], [17.8, 1], [24, 1]])}${sunSprite("#ffe0a0", "#ff9a4e", "#f2643c", "#ffb27a")}</g></g>`;
  const moon = `<g opacity="0">${anim("opacity", [[0, 1], [5.6, 1], [6.2, 0], [18.8, 0], [19.2, 1], [24, 1]])}<g><animateMotion path="${moonPath}" keyPoints="0.42;1;1;0;0.42" keyTimes="0;${kt(5.9)};${kt(19)};${kt(19.001)};1" calcMode="linear" ${REP}/>${moonSprite()}</g></g>`;
  // 星（4 つのグループで別々にまたたく）
  const R = rng(77), groups = [[], [], [], []];
  let n = 0;
  while (n < 44) {
    const x = Math.floor(R() * GW), y = Math.floor(R() * 44);
    if (y > landTop[x] - 3) continue;
    groups[n % 4].push([x, y, R() < 0.25 ? "#fff3c4" : R() < 0.5 ? "#cfe0ff" : "#ffffff"]);
    n++;
  }
  let stars = "";
  groups.forEach((g, i) => {
    const cv = new Cv(); g.forEach(([x, y, c]) => cv.set(x, y, c));
    stars += `<g>${svgOf(cv)}<animate attributeName="opacity" values="1;0.25;1" dur="${2.2 + i * 0.7}s" begin="-${i * 0.9}s" repeatCount="indefinite"/></g>`;
  });
  const big = [[30, 9], [124, 6], [176, 15]].map(([x, y], i) => {
    const cv = new Cv(); cv.set(x, y, "#ffffff"); [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(([a, b]) => cv.set(x + a, y + b, "#bcd0ff/0.8"));
    return `<g>${svgOf(cv)}<animate attributeName="opacity" values="1;0.3;1;1" keyTimes="0;0.3;0.6;1" dur="${3.1 + i}s" begin="-${i * 1.3}s" repeatCount="indefinite"/></g>`;
  }).join("");
  const starLayer = `<g opacity="0">${anim("opacity", [[0, 1], [4.6, 1], [5.6, 0], [19.3, 0], [20.3, 1], [24, 1]])}${stars}${big}</g>`;
  return starLayer + moon + sun;
}

/* ---------- 雲 ---------- */
function cloudSvg(puffs, seed) {
  const cv = new Cv(48, 16);
  const bottom = Math.max(...puffs.map(([, cy, r]) => cy + r * 0.6));
  for (let y = 0; y < 16; y++) for (let x = 0; x < 48; x++) {
    let inside = false, best = -9;
    for (const [cx, cy, r] of puffs) { const d = Math.hypot(x - cx, (y - cy) * 1.15); if (d <= r) { inside = true; best = Math.max(best, (-(x - cx) * 0.5 - (y - cy)) / r); } }
    if (!inside || y > bottom) continue;
    let c = best > 0.35 ? "#ffffff" : best > -0.25 ? "#eef3fd" : "#cfd9f1";
    if (y >= bottom - 1) c = "#b4c2e6";
    else if (y >= bottom - 2 && bayer(x, y) < 0.5) c = "#cfd9f1";
    if (hash(x, y, seed) < 0.04 && c === "#eef3fd") c = "#ffffff";
    cv.set(x, y, c);
  }
  // 色ごとに時刻で染める
  let s = "";
  for (const [c, rects] of runsOf(cv)) {
    const [f, st] = encode(rects);
    const kf = TINT_HOURS.map((h) => [h, mix(tintAt(c, h, 1.6), "#141a3e", Math.max(0, interp(NIGHT_A, h) - 0.3))]);
    if (f) s += `<path d="${f}">${anim("fill", kf)}</path>`;
    if (st) s += `<path fill="none" d="${st}">${anim("stroke", kf)}</path>`;
  }
  return s;
}
function clouds() {
  const list = [
    [[[8, 8, 6], [15, 6, 7], [23, 8, 6], [30, 10, 4]], 9, 95, 0.1],
    [[[6, 9, 4], [12, 7, 5], [18, 9, 4]], 20, 130, 0.55],
    [[[5, 10, 3.5], [10, 9, 4.5], [16, 10, 3.5], [21, 11, 3]], 27, 75, 0.8],
  ];
  return list.map(([puffs, y, period, phase], i) => `<g><animateTransform attributeName="transform" type="translate" values="-50 ${y - 8};${GW + 4} ${y - 8}" dur="${period}s" begin="-${fx(period * phase)}s" repeatCount="indefinite"/>${cloudSvg(puffs, 300 + i)}</g>`).join("");
}

/* =========================================================
   動く小物
   ========================================================= */
// 作物（風で揺れる）
function crops() {
  let s = "";
  const tom = [74, 85, 96, 107, 118], car = [72, 78, 84, 90, 96, 102, 108, 114, 120, 126];
  const groups = [[], [], []];
  tom.forEach((x, i) => groups[i % 3].push(["tm", x, 66]));
  car.forEach((x, i) => groups[(i + 1) % 3].push(["ca", x, 76]));
  groups.forEach((g, i) => {
    const A = g.map(([t, x, y]) => use(`${t}0`, x, y)).join(""), B = g.map(([t, x, y]) => use(`${t}1`, x, y)).join("");
    s += flipbook([A, B], [3, 2], 2.4, -i * 0.8);
  });
  return s;
}
function cabbages(cv) {
  [71, 80, 89, 98, 107, 116, 125].forEach((x, i) => cv.stamp(CABBAGE, CROPP, x - 3, 67 + (i % 2)));
}
cabbages(OBJ);

// 煙突の煙（朝と夕方）
function smoke() {
  const base = ["#f3f0f7", "#cdc7dc"];
  const kf = base.map((c) => TINT_HOURS.map((h) => [h, tintAt(c, h, 1.2)]));
  const puff = (r) => { const cv = new Cv(9, 9); for (let y = 0; y < 9; y++) for (let x = 0; x < 9; x++) { const d = Math.hypot(x - 4, y - 4); if (d <= r) cv.set(x, y, Math.hypot(x - 3.4, y - 3.4) < r * 0.75 ? "a" : "b"); } return cv; };
  const puffSvg = (r) => {
    const cv = puff(r); let s = "";
    for (const [c, rects] of runsOf(cv)) { const [f, st] = encode(rects, -4, -4); const k = kf[c === "a" ? 0 : 1]; if (f) s += `<path d="${f}">${anim("fill", k)}</path>`; if (st) s += `<path fill="none" d="${st}">${anim("stroke", k)}</path>`; }
    return s;
  };
  const sizes = [1.2, 1.9, 2.6, 3.2].map(puffSvg);
  let s = "";
  for (let i = 0; i < 4; i++) {
    const begin = -i * 0.75;
    s += `<g opacity="0"><animateTransform attributeName="transform" type="translate" values="0 0;3 -9;8 -18" dur="3s" begin="${begin}s" repeatCount="indefinite"/><animate attributeName="opacity" values="0;0.95;0.7;0" keyTimes="0;0.15;0.6;1" dur="3s" begin="${begin}s" repeatCount="indefinite"/>${flipbook(sizes, [1, 1, 1, 1], 3, begin)}</g>`;
  }
  return `<g transform="translate(50 11)" opacity="0">${anim("opacity", [[0, 0], [5.6, 0], [6.2, 1], [8.6, 1], [9.4, 0], [17.4, 0], [18, 1], [19.4, 1], [20, 0], [24, 0]])}${s}</g>`;
}

// 木陰（太陽の位置に合わせて動く）
function treeShadow() {
  const cv = new Cv(60, 12);
  for (let y = 0; y < 12; y++) for (let x = 0; x < 60; x++) {
    const d = Math.hypot((x - 30) / 24, (y - 5) / 4.6);
    if (d <= 1 && (d < 0.78 || bayer(x, y) < 0.5)) cv.set(x, y, "#1b3a2a/0.32");
  }
  return `<g opacity="0">${anim("opacity", [[0, 0], [6, 0], [7.5, 1], [17, 1], [18.4, 0], [24, 0]])}<g><animateTransform attributeName="transform" type="translate" values="${TREE.x - 30 + 10} 64;${TREE.x - 30 + 10} 64;${TREE.x - 30} 65;${TREE.x - 30 - 10} 64;${TREE.x - 30 - 10} 64" keyTimes="0;${kt(7)};${kt(12)};${kt(17.5)};1" ${REP}/>${svgOf(cv)}</g></g>`;
}

// 鳥（朝と午後に横切る）
function birds() {
  const flock = (dir) => [[0, 0, 0], [-7, 3, 0.12], [-12, -2, 0.25]].map(([dx, dy, ph]) =>
    `<g transform="translate(${dir > 0 ? dx : -dx} ${dy})">${flipbook([use("bd0"), use("bd1")], [1, 1], 0.36, -ph)}</g>`).join("");
  const fly = (h0, h1, x0, x1, y, dir) =>
    `<g opacity="0">${showDuring([[h0, h1]])}<g><animateTransform attributeName="transform" type="translate" values="${x0} ${y};${x0} ${y};${x1} ${y - 6};${x1} ${y - 6}" keyTimes="0;${kt(h0)};${kt(h1)};1" ${REP}/>${flock(dir)}</g></g>`;
  return fly(8.2, 9.6, -10, 214, 20, 1) + fly(14.6, 16.2, 214, -14, 15, -1);
}

// 蝶（猫が追いかける）
const BF = [[9.7, 98, 62], [10.3, 104, 68], [10.7, 114, 66], [11.0, 122, 70], [11.15, 118, 60], [11.35, 110, 66], [11.6, 104, 70], [11.85, 112, 66], [12.1, 126, 70], [12.25, 132, 58], [12.6, 150, 40], [13.0, 176, 16]];
function butterfly() {
  const kf = [[0, BF[0][1], BF[0][2]], ...BF, [24, BF.at(-1)[1], BF.at(-1)[2]]];
  return `<g opacity="0">${showDuring([[9.7, 13]])}<g><animateTransform attributeName="transform" type="translate" values="${kf.map((k) => `${k[1]} ${k[2]}`).join(";")}" keyTimes="${kf.map((k) => kt(k[0])).join(";")}" ${REP}/><g><animateTransform attributeName="transform" type="translate" values="0 0;0 -2;0 0" dur="0.5s" repeatCount="indefinite"/>${flipbook([use("bf0"), use("bf1")], [1, 1], 0.18)}</g></g></g>`;
}

// ホタル（夜）
function fireflies() {
  const pts = [[88, 60], [112, 56], [130, 66], [168, 58], [186, 64], [76, 70], [140, 52], [104, 72]];
  const s = pts.map(([x, y], i) => {
    const r = 3 + (i % 3);
    const path = `M${x} ${y}c${r} -${r} ${r * 2} ${r} ${r * 3} 0s${-r} -${r * 2} ${-r * 3} 0z`;
    const cv = new Cv(3, 3); cv.set(1, 1, "#fbffa8"); [[0, 1], [2, 1], [1, 0], [1, 2]].forEach(([a, b]) => cv.set(a, b, "#c9f25a/0.45"));
    return `<g><animateMotion path="${path}" dur="${7 + (i % 4) * 1.7}s" begin="-${i * 1.3}s" repeatCount="indefinite"/><g>${svgOf(cv, -1, -1)}<animate attributeName="opacity" values="0;1;1;0;0" keyTimes="0;0.15;0.45;0.6;1" dur="${2.4 + (i % 3) * 0.6}s" begin="-${i * 0.7}s" repeatCount="indefinite"/></g></g>`;
  }).join("");
  return `<g opacity="0">${anim("opacity", [[0, 1], [4.2, 1], [5, 0], [19.6, 0], [20.4, 1], [24, 1]])}${s}</g>`;
}

// 家の明かり（窓・ランタン・地面へのこぼれ光）
function lights() {
  const win = new Cv();
  for (let y = WIN.y0 + 1; y < WIN.y1; y++) for (let x = WIN.x0 + 1; x < WIN.x1; x++) {
    if (x === 45 || x === 46 || y === 50) continue;
    const py0 = y < 50 ? 46 : 51;
    let c = y - py0 <= 0 ? "#ffc65e" : "#ffe08a";
    if (x === 38 || x === 53) c = "#f0a05a";
    if ((x === 41 || x === 50) && y > 51) c = "#fff3c0";
    win.set(x, y, c);
  }
  const spill = new Cv();
  for (let y = 62; y <= 75; y++) {
    const grow = (y - 62) * 0.7, a = Math.round(WIN.x0 - 1 - grow), b = Math.round(WIN.x1 + 1 + grow);
    for (let x = a; x <= b; x++) {
      if (y <= 65 && x >= 9 && x <= 62) continue;
      const edge = x - a < 2 || b - x < 2 || y > 72;
      if (edge && bayer(x, y) < 0.5) continue;
      spill.set(x, y, `#ffcf73/${y < 70 ? 0.2 : 0.13}`);
    }
  }
  const lamp = new Cv();
  lamp.disc(32, 50, 9.5, "#ffd27a/0.08");
  const lamp2 = new Cv(); lamp2.disc(32, 50, 6, "#ffd27a/0.1");
  const lamp3 = new Cv(); lamp3.disc(32, 50, 3, "#ffe3a0/0.16");
  lamp.set(32, 50, null);
  const glass = new Cv(); glass.set(32, 50, "#fff6c8"); glass.set(32, 51, "#ffd36b");
  return `<g opacity="0">${showDuring([[0, 6.3], [18.5, 24]])}${svgOf(lamp)}${svgOf(lamp2)}${svgOf(lamp3)}${svgOf(glass)}</g>` +
    `<g opacity="0">${showDuring([[4.8, 6.4], [18.7, 23.2]])}${svgOf(win)}${svgOf(spill)}</g>`;
}

/* =========================================================
   猫の一日
   ========================================================= */
const MAT = [24, 68], BOWL_EAT = [41, 69];
const CAT_NIGHT = 0.5; // 真夜中に色かぶりを打ち消す割合
// [開始, 終了, ポーズ, 向き(1:右 -1:左), 始点, 終点]
const PLAN = [
  [0, 5.6, "sleep", 1, MAT],
  [5.6, 6.0, "sit", 1, MAT],
  [6.0, 6.6, "stretch", 1, MAT],
  [6.6, 6.8, "sit", 1, MAT],
  [6.8, 7.3, "walk", 1, MAT, BOWL_EAT],
  [7.3, 8.1, "eat", 1, BOWL_EAT],
  [8.1, 8.9, "walk", 1, BOWL_EAT, [62, 80]],
  [8.9, 9.7, "walk", 1, [62, 80], [90, 80]],
  [9.7, 10.2, "eat", 1, [90, 80]],
  [10.2, 10.6, "sit", 1, [90, 80]],
  [10.6, 11.0, "trot", 1, [90, 80], [116, 80]],
  [11.0, 11.15, "jump", 1, [116, 80], [124, 78]],
  [11.15, 11.3, "sit", 1, [124, 80]],
  [11.3, 11.6, "trot", -1, [124, 80], [108, 80]],
  [11.6, 11.8, "sit", -1, [108, 80]],
  [11.8, 12.1, "trot", 1, [108, 80], [126, 80]],
  [12.1, 12.25, "jump", 1, [126, 80], [133, 78]],
  [12.25, 12.6, "sit", 1, [134, 80]],
  [12.6, 13.0, "walk", 1, [134, 80], [141, 75]],
  [13.0, 15.0, "sleep", 1, [141, 75]],
  [15.0, 15.4, "stretch", 1, [141, 75]],
  [15.4, 16.2, "walk", 1, [141, 75], [168, 80]],
  [16.2, 16.9, "groom", 1, [168, 80]],
  [16.9, 17.3, "walk", 1, [168, 80], [178, 80]],
  [17.3, 17.45, "jump", 1, [178, 80], [186, 73]],
  [17.45, 18.6, "sit", 1, [186, 73]],
  [18.6, 18.75, "jump", -1, [186, 73], [176, 80]],
  [18.75, 20.6, "trot", -1, [176, 80], [44, 80]],
  [20.6, 21.2, "walk", -1, [44, 80], MAT],
  [21.2, 21.6, "sit", 1, MAT],
  [21.6, 24, "sleep", 1, MAT],
];
const STATUS = [
  [0, 5.6, "zzz… おうちの前でねてる"], [5.6, 7, "おはよう、のびー"], [7, 8.1, "朝ごはん"], [8.1, 10, "畑のみまわり"],
  [10, 12.6, "ちょうちょを追いかける"], [12.6, 15.2, "木かげでお昼寝"], [15.2, 16.2, "おさんぽ"], [16.2, 17.3, "毛づくろい"],
  [17.3, 18.7, "夕日をながめる"], [18.7, 21.2, "おうちに帰る"], [21.2, 24, "おやすみ"],
];
function catLayer() {
  const pos = [];
  for (const [a, b, , , p0, p1] of PLAN) { pos.push([a, ...p0]); pos.push([b, ...(p1 || p0)]); }
  const kf = pos.filter((p, i) => i === 0 || p[0] !== pos[i - 1][0] || p[1] !== pos[i - 1][1] || p[2] !== pos[i - 1][2]);
  const face = PLAN.map(([a, , , f]) => [a, f]).filter((p, i, arr) => i === 0 || p[1] !== arr[i - 1][1]);
  const segs = (pose) => PLAN.filter((p) => p[2] === pose).map((p) => [p[0], p[1]]);
  const shadow = (w) => { const cv = new Cv(w + 2, 2); for (let x = 1; x <= w; x++) cv.set(x, 0, "#1a1222/0.3"); for (let x = 3; x <= w - 2; x++) cv.set(x, 1, "#1a1222/0.3"); return svgOf(cv, -Math.floor((w + 2) / 2), -1); };
  const pose = (name, body, w) => `<g opacity="0">${showDuring(segs(name))}${shadow(w)}${body}</g>`;
  const poses =
    pose("walk", flipbook(WALK.map((id) => use(id)), [1, 1, 1, 1], 0.44), 15) +
    pose("trot", flipbook(TROT.map((id) => use(id)), [1, 1, 1, 1], 0.34), 15) +
    pose("sit", flipbook([use("cs"), use("csb"), use("cs"), use("cst")], [26, 2, 14, 5], 4.7), 11) +
    pose("sleep", flipbook([use("cz0"), use("cz1")], [1, 1], 2.6), 15) +
    pose("stretch", use("cx"), 17) +
    pose("eat", flipbook([use("ce0"), use("ce1")], [1, 1], 0.5), 15) +
    pose("groom", flipbook([use("cg0"), use("cg1")], [1, 1], 0.7), 11) +
    pose("jump", use("cj"), 12);
  return `<g><animateTransform attributeName="transform" type="translate" values="${kf.map((p) => `${p[1]} ${p[2]}`).join(";")}" keyTimes="${kf.map((p) => kt(p[0])).join(";")}" ${REP}/>
<g><animateTransform attributeName="transform" type="scale" values="${face.map((p) => `${p[1]} 1`).join(";")}" keyTimes="${face.map((p) => kt(p[0])).join(";")}" calcMode="discrete" ${REP}/>${poses}</g></g>`;
}
// 寝ているときの zzz（暗い時間でも読めるよう色かぶりの上に描く）
function zzz() {
  const segs = PLAN.filter((p) => p[2] === "sleep").map((p) => [p[0], p[1]]);
  const pos = segs.map(([a, b]) => PLAN.find((p) => p[0] === a)[4]);
  const z = [0, 1, 2].map((i) => `<g opacity="0"><animateTransform attributeName="transform" type="translate" values="8 -9;10 -14;13 -20" dur="2.7s" begin="-${fx(i * 0.9)}s" repeatCount="indefinite"/><animate attributeName="opacity" values="0;1;1;0" keyTimes="0;0.15;0.7;1" dur="2.7s" begin="-${fx(i * 0.9)}s" repeatCount="indefinite"/>${flipbook([use("zs"), use("zz")], [1, 1], 2.7, -i * 0.9)}</g>`).join("");
  const posKF = [];
  segs.forEach(([a, b], i) => { posKF.push([a, pos[i]]); posKF.push([b, pos[i]]); });
  const kf = [[0, posKF[0][1]], ...posKF, [24, posKF.at(-1)[1]]];
  return `<g opacity="0">${showDuring(segs)}<g><animateTransform attributeName="transform" type="translate" values="${kf.map((p) => p[1].join(" ")).join(";")}" keyTimes="${kf.map((p) => kt(p[0])).join(";")}" calcMode="discrete" ${REP}/>${z}</g></g>`;
}

/* =========================================================
   タイムバー（自動で動くスライダー）
   ========================================================= */
const DIGITS = {
  0: [".##.", "#..#", "#..#", "#..#", "#..#", ".##."], 1: [".#..", "##..", ".#..", ".#..", ".#..", "###."],
  2: [".##.", "#..#", "...#", "..#.", ".#..", "####"], 3: ["###.", "...#", ".##.", "...#", "...#", "###."],
  4: ["..#.", ".##.", "#.#.", "####", "..#.", "..#."], 5: ["####", "#...", "###.", "...#", "#..#", ".##."],
  6: [".##.", "#...", "###.", "#..#", "#..#", ".##."], 7: ["####", "...#", "..#.", "..#.", ".#..", ".#.."],
  8: [".##.", "#..#", ".##.", "#..#", "#..#", ".##."], 9: [".##.", "#..#", "#..#", ".###", "...#", ".##."],
};
for (let d = 0; d <= 9; d++) {
  const rows = DIGITS[d], sh = grid(5, 7);
  rows.forEach((r, j) => [...r].forEach((ch, i) => { if (ch === "#") sh[j + 1][i + 1] = "s"; }));
  rows.forEach((r, j) => [...r].forEach((ch, i) => { if (ch === "#") sh[j][i] = "#"; }));
  defSprite(`d${d}`, rowsOf(sh), { "#": "#f6ead2", s: "#5a3f52" }, 0, 0);
}
function timeBar() {
  const y0 = SCENE_H, BS = 4;
  const L = 120, R = 776, TY = y0 + 40;
  const jp = `font-family="'Hiragino Sans','Hiragino Kaku Gothic ProN','Yu Gothic UI','Meiryo','Noto Sans JP',sans-serif"`;
  const mono = `font-family="ui-monospace,SFMono-Regular,Menlo,Consolas,monospace"`;
  let s = `<rect y="${y0}" width="${W}" height="${BAR_H}" fill="#1d1a2c"/><rect y="${y0}" width="${W}" height="4" fill="#120f1d"/><rect y="${y0 + 4}" width="${W}" height="4" fill="#2b2640"/>`;
  // 時計（ドット数字）
  let clock = "";
  const at = (id, x) => use(id, x, 0);
  for (let t = 0; t <= 2; t++) clock += `<g opacity="0">${showDuring([[t * 10, Math.min(24, t * 10 + 10)]])}${at(`d${t}`, 0)}</g>`;
  for (let o = 0; o <= 9; o++) {
    const segs = [0, 10, 20].map((t) => [t + o, t + o + 1]).filter(([a]) => a < 24);
    clock += `<g opacity="0">${showDuring(segs)}${at(`d${o}`, 5)}</g>`;
  }
  clock += `<rect x="10" y="1" width="1" height="1" fill="#f6ead2"/><rect x="10" y="4" width="1" height="1" fill="#f6ead2"/>` + at("d0", 12) + at("d0", 17);
  s += `<g transform="translate(16 ${y0 + 20}) scale(${BS})" shape-rendering="crispEdges">${clock}</g>`;
  // 状態テキスト
  for (const [a, b, t] of STATUS) s += `<text x="${L}" y="${y0 + 30}" ${jp} font-size="19" font-weight="700" fill="#f6ead2" opacity="0">${t}${showDuring([[a, b]])}</text>`;
  s += `<text x="${R}" y="${y0 + 29}" text-anchor="end" ${mono} font-size="13" fill="#a29ac0">uni-bit's cat · one day in ${DUR}s</text>`;
  // トラック（その時刻の空の色）
  let track = "";
  const cw = (R - L) / 24;
  for (let h = 0; h < 24; h++) track += `<rect x="${fx(L + h * cw)}" y="${TY}" width="${fx(cw + 0.5)}" height="8" fill="${skyMid(h + 0.5)}"/>`;
  s += `<g shape-rendering="crispEdges"><rect x="${L - 4}" y="${TY - 4}" width="${R - L + 8}" height="16" fill="#120f1d"/>${track}`;
  s += `<rect x="${L}" y="${TY}" width="${R - L}" height="8" fill="#120f1d" opacity="0.55"><animate attributeName="x" values="${L};${R}" ${REP}/><animate attributeName="width" values="${R - L};0" ${REP}/></rect>`;
  for (let h = 0; h <= 24; h += 6) s += `<rect x="${fx(L + h * cw - 2)}" y="${TY + 12}" width="4" height="4" fill="#5d557a"/>`;
  s += `</g>`;
  // つまみ（肉球）
  const paw = new Cv(7, 7);
  paw.stamp([".kkkkk.", "kwpwpwk", "kpwpwpk", "kwpppwk", "kwpppwk", "kwwwwwk", ".kkkkk."], { k: "#2a1b2e", w: "#fff4e4", p: "#f48d9c" });
  s += `<g><animateTransform attributeName="transform" type="translate" values="${L - 14} ${TY - 10};${R - 14} ${TY - 10}" ${REP}/><g transform="scale(${BS})" shape-rendering="crispEdges">${svgOf(paw)}</g></g>`;
  return s;
}

/* =========================================================
   組み立て
   ========================================================= */
const tints = `<g clip-path="url(#land)"><rect width="${GW}" height="${GH}" fill="${WARM[0][1]}" opacity="0">${anim("fill", WARM.map((k) => [k[0], k[1]]))}${anim("opacity", WARM.map((k) => [k[0], k[2]]))}</rect><rect width="${GW}" height="${GH}" fill="${NIGHT_C}" opacity="0">${anim("opacity", NIGHT_A)}</rect></g>`;
const food = `<g opacity="0">${showDuring([[6.2, 7.7]])}${use("food0", BOWL.x + 1, BOWL.y - 1)}</g><g opacity="0">${showDuring([[7.7, 8.1]])}${use("food1", BOWL.x + 1, BOWL.y - 1)}</g>`;

const scene = [
  skyLayer(),
  celestial(),
  clouds(),
  birds(),
  svgOf(BG),
  treeShadow(),
  svgOf(OBJ),
  crops(),
  food,
  butterfly(),
  catLayer(),
  svgOf(FG),
  tints,
  // 夜でも猫が背景に埋もれないよう、色かぶりの上にもう一度うすく重ねる
  `<g opacity="0">${anim("opacity", NIGHT_A.map(([h, a]) => [h, fx((a / Math.max(...NIGHT_A.map((k) => k[1]))) * CAT_NIGHT)]))}${catLayer()}</g>`,
  smoke(),
  lights(),
  zzz(),
  fireflies(),
].join("\n");

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="一軒家と畑と木のある場所で過ごす猫の一日。夜は玄関の前で丸くなって眠り、朝にのびをしてごはんを食べ、畑を見回り、ちょうちょを追いかけ、木かげで昼寝し、切り株の上で夕日を眺めて家に帰る">
<defs><clipPath id="card"><rect width="${W}" height="${H}" rx="12"/></clipPath><clipPath id="land"><path d="${LAND_D}"/></clipPath>
${DEFS.join("\n")}</defs>
<g clip-path="url(#card)">
<g transform="scale(${S})" shape-rendering="crispEdges">
${scene}
</g>
${timeBar()}
</g>
</svg>
`;
mkdirSync("assets", { recursive: true });
writeFileSync("assets/cat-day.svg", svg);
console.log(`assets/cat-day.svg ${(svg.length / 1024).toFixed(1)} KB`);

// 確認用: スプライト一覧
const si = process.argv.indexOf("--sheet");
if (si > 0) {
  const ids = Object.keys(SPR);
  const cell = 26, sc = 8, cols = 6;
  const rowsN = Math.ceil(ids.length / cols);
  let b = "";
  ids.forEach((id, i) => {
    const cx = (i % cols) * cell * sc, cy = Math.floor(i / cols) * cell * sc;
    b += `<rect x="${cx}" y="${cy}" width="${cell * sc}" height="${cell * sc}" fill="${i % 2 ? "#56973f" : "#c69a6b"}"/>`;
    b += `<g transform="translate(${cx + (cell * sc) / 2} ${cy + cell * sc - 40}) scale(${sc})" shape-rendering="crispEdges">${use(id)}</g>`;
    b += `<text x="${cx + 6}" y="${cy + 18}" font-size="16" font-family="monospace" fill="#fff">${id}</text>`;
  });
  writeFileSync(process.argv[si + 1], `<svg xmlns="http://www.w3.org/2000/svg" width="${cols * cell * sc}" height="${rowsN * cell * sc}"><defs>${DEFS.join("")}</defs>${b}</svg>`);
}
