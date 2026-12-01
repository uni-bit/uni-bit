// Cat's Day — 一軒家と畑と木のある場所で、猫の一日をピクセルアートで描く SVG を生成する。
// 使い方: node scripts/cat-day.mjs  → assets/cat-day.svg
import { writeFileSync, mkdirSync } from "node:fs";

const S = 5;              // 1 ドット = 5px
const GW = 160, GH = 64;  // シーンのドット数
const W = GW * S, SCENE_H = GH * S, BAR_H = 64, H = SCENE_H + BAR_H;
const DUR = 36;           // 一日 = 36 秒
const kt = (h) => +(h / 24).toFixed(5);
const anim = (attr, frames, extra = "") =>
  `<animate attributeName="${attr}" values="${frames.map((f) => f[1]).join(";")}" keyTimes="${frames.map((f) => kt(f[0])).join(";")}" dur="${DUR}s" repeatCount="indefinite"${extra}/>`;

// 区間 [h0,h1) の間だけ表示する（discrete）
function showDuring(segs) {
  const pts = new Set([0]);
  segs.forEach(([a, b]) => { if (a < 24) pts.add(a); if (b < 24) pts.add(b); });
  const ks = [...pts].sort((a, b) => a - b);
  const on = (h) => segs.some(([a, b]) => h >= a && h < b);
  return `<animate attributeName="opacity" values="${ks.map((h) => (on(h) ? 1 : 0)).join(";")}" keyTimes="${ks.map(kt).join(";")}" calcMode="discrete" dur="${DUR}s" repeatCount="indefinite"/>`;
}

// ---------- ドット描画ヘルパー ----------
const px = (x, y, w, h, c) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${c}"/>`;
function sprite(rows, pal, ox = 0, oy = 0) {
  let out = "";
  rows.forEach((row, y) => {
    let x = 0;
    while (x < row.length) {
      const ch = row[x];
      if (ch === ".") { x++; continue; }
      let e = x;
      while (e < row.length && row[e] === ch) e++;
      out += px(ox + x, oy + y, e - x, 1, pal[ch]);
      x = e;
    }
  });
  return out;
}
const mirror = (rows) => rows.map((r) => [...r].reverse().join(""));

// ---------- 猫のスプライト（右向き） ----------
const CAT = { o: "#f0a04b", d: "#c8742c", w: "#fff4e0", k: "#2b1d14", p: "#f7a1b0" };
const SIT = [
  "........o.o.",
  "........oooo",
  "........okok",
  "........oopo",
  "o......owww.",
  "o.....oowoo.",
  ".o..odooooo.",
  "..ooodooooo.",
  "...oodoowow.",
];
const WALK_A = [
  ".........o.o",
  ".........ooo",
  "o........oko",
  ".o.odododop.",
  "..ooooooooo.",
  "...owwwwwo..",
  "...o.o..o.o.",
];
const WALK_B = [
  ".........o.o",
  ".........ooo",
  "o........oko",
  ".o.odododop.",
  "..ooooooooo.",
  "...owwwwwo..",
  "....o.o.o.o.",
];
const SLEEP = [
  "....dooood..",
  "..ooodoooooo",
  ".oooooooookk",
  ".ooooodoooo.",
  "owwwwwwwwo..",
];

// ---------- 一日のスケジュール ----------
// [開始, 終了, 状態, 向き]
const PLAN = [
  [0, 6, "sleep"], [6, 7, "sit", "R"], [7, 7.3, "walk", "R"], [7.3, 8, "sit", "R"],
  [8, 9.5, "walk", "R"], [9.5, 10, "sit", "R"], [10, 10.5, "walk", "R"], [10.5, 11, "walk", "L"],
  [11, 11.5, "walk", "R"], [11.5, 12, "walk", "L"], [12, 12.7, "walk", "R"], [12.7, 15, "sleep"],
  [15, 15.7, "walk", "R"], [15.7, 19, "sit", "R"], [19, 21, "walk", "L"], [21, 24, "sleep"],
];
// 猫の x 位置（ドット）
const CAT_X = [[0, 18], [7, 18], [7.3, 30], [9.5, 70], [10, 70], [10.5, 88], [11, 74], [11.5, 90], [12, 82], [12.7, 98], [15, 98], [15.7, 132], [19, 132], [21, 18], [24, 18]];
const STATUS = [
  [0, 6, "zzz… おうちの前でねてる"], [6, 7, "おはよう、のびー"], [7, 8, "朝ごはん"], [8, 10, "畑のみまわり"],
  [10, 12, "ちょうちょを追いかける"], [12, 15, "木かげでお昼寝"], [15, 17, "おさんぽ"], [17, 19, "夕日をながめる"],
  [19, 21, "おうちに帰る"], [21, 24, "おやすみ"],
];
const FEET = 60; // 猫の足元の y（ドット）

function catLayer() {
  const segs = (state, dir) => PLAN.filter((p) => p[2] === state && (!dir || p[3] === dir)).map((p) => [p[0], p[1]]);
  const body = (rows) => sprite(rows, CAT, 0, FEET - rows.length);
  const flip = (a, b) =>
    `<g>${body(a)}<animate attributeName="opacity" values="1;0" dur=".5s" calcMode="discrete" repeatCount="indefinite"/></g>` +
    `<g opacity="0">${body(b)}<animate attributeName="opacity" values="0;1" dur=".5s" calcMode="discrete" repeatCount="indefinite"/></g>`;
  const zzz =
    `<g fill="#ffffff" font-family="monospace" font-weight="700">` +
    [0, 0.7, 1.4].map((d, i) => `<text x="${10 + i * 2}" y="${FEET - 6}" font-size="${3 + i}" opacity="0">z<animate attributeName="opacity" values="0;1;0" dur="2.1s" begin="${d}s" repeatCount="indefinite"/><animateTransform attributeName="transform" type="translate" values="0 0;2 -6" dur="2.1s" begin="${d}s" repeatCount="indefinite"/></text>`).join("") +
    `</g>`;
  return `<g>
  <animateTransform attributeName="transform" type="translate" values="${CAT_X.map(([, x]) => `${x} 0`).join(";")}" keyTimes="${CAT_X.map(([h]) => kt(h)).join(";")}" dur="${DUR}s" repeatCount="indefinite"/>
  <g opacity="0">${showDuring(segs("sleep"))}${body(SLEEP)}${zzz}</g>
  <g opacity="0">${showDuring(segs("sit", "R"))}${body(SIT)}</g>
  <g opacity="0">${showDuring(segs("walk", "R"))}${flip(WALK_A, WALK_B)}</g>
  <g opacity="0">${showDuring(segs("walk", "L"))}${flip(mirror(WALK_A), mirror(WALK_B))}</g>
</g>`;
}

// ---------- 背景 ----------
const SKY = [[0, "#0b1026"], [4.5, "#141a3f"], [5.6, "#5b4a8a"], [6.3, "#f4a6a0"], [7.2, "#9fd3f0"], [12, "#79c4f0"], [16.3, "#8fcff0"], [17.6, "#f39c5b"], [18.6, "#b4587a"], [19.4, "#2a2457"], [20.5, "#0b1026"], [24, "#0b1026"]];
const NIGHT = [[0, 0.55], [5, 0.5], [6.4, 0.12], [7.2, 0], [16.8, 0], [18, 0.15], [19.3, 0.4], [20.5, 0.55], [24, 0.55]];
const DUSK = [[0, 0], [5.6, 0], [6.3, 0.18], [7.2, 0], [16.8, 0], [17.8, 0.25], [18.8, 0], [24, 0]];
const LIGHTS = [[0, 1], [5.8, 1], [6.5, 0], [18.6, 0], [19.2, 1], [24, 1]];
const STARS = [[0, 1], [4.8, 1], [5.8, 0], [19.4, 0], [20.4, 1], [24, 1]];

function hills() {
  let far = "", near = "";
  for (let x = 0; x < GW; x++) {
    const h1 = Math.round(41 + 3 * Math.sin(x / 13) + 1.5 * Math.sin(x / 5.1 + 2));
    const h2 = Math.round(48 + 2 * Math.sin(x / 9 + 1));
    far += px(x, h1, 1, GH - h1, "#5f9e6e");
    near += px(x, h2, 1, GH - h2, "#76b85a");
  }
  return far + near;
}

function tree(cx, cy, r, trunkTop, base) {
  let s = px(cx - 1, trunkTop, 3, base - trunkTop, "#7a4b2a") + px(cx + 1, trunkTop, 1, base - trunkTop, "#5c3820");
  for (let y = -r; y <= r; y++)
    for (let x = -r; x <= r; x++) {
      const d = Math.hypot(x, y * 1.1);
      if (d > r + 0.3) continue;
      const c = d > r - 1.3 && (x > 0 || y > 0) ? "#2f7a3c" : x + y < -r / 2 ? "#6cc25a" : "#45a049";
      s += px(cx + x, cy + y, 1, 1, c);
    }
  return s;
}

function house() {
  let s = "";
  // 壁
  s += px(10, 40, 26, 15, "#f3e3c3") + px(10, 40, 26, 1, "#d8c39d") + px(35, 40, 1, 15, "#d8c39d");
  // 屋根
  for (let i = 0; i < 11; i++) s += px(23 - i - 2, 29 + i, 2 * i + 4 + 2, 1, i % 3 === 0 ? "#a8322a" : "#c9443a");
  // 煙突
  s += px(29, 28, 4, 6, "#8a5a44") + px(28, 27, 6, 1, "#6e4433");
  // ドア
  s += px(16, 45, 6, 10, "#8b5a2b") + px(16, 45, 6, 1, "#6b4220") + px(20, 50, 1, 1, "#f2c14e");
  // 窓
  s += px(25, 43, 8, 6, "#5b3a22") + px(26, 44, 6, 4, "#a9dcf5") + px(28, 44, 1, 4, "#5b3a22") + px(26, 46, 6, 1, "#5b3a22");
  // 植木鉢
  s += px(11, 52, 3, 3, "#b5653b") + px(11, 50, 3, 2, "#e85d75");
  return s;
}
const windowGlow = () =>
  `<g opacity="0">${anim("opacity", LIGHTS)}${px(26, 44, 6, 4, "#ffd36b")}${px(28, 44, 1, 4, "#5b3a22")}${px(26, 46, 6, 1, "#5b3a22")}${px(24, 49, 10, 1, "#ffd36b80")}</g>`;

function field() {
  let s = px(58, 52, 46, 6, "#7a5232");
  for (let row = 0; row < 3; row++) {
    s += px(58, 52 + row * 2, 46, 1, "#6a4528");
    for (let x = 60 + (row % 2) * 2; x < 102; x += 4) {
      const crop = (x + row) % 3;
      s += px(x, 51 + row * 2, 1, 1, "#4caf50") + px(x - 1, 50 + row * 2, 1, 1, "#66cc5a") + px(x + 1, 50 + row * 2, 1, 1, "#66cc5a");
      if (crop === 0) s += px(x, 52 + row * 2, 1, 1, "#f08a24"); // にんじん
      if (crop === 1) s += px(x, 50 + row * 2, 1, 1, "#e53935"); // トマト
    }
  }
  // かかし
  s += px(80, 42, 1, 10, "#8b5a2b") + px(77, 45, 7, 1, "#8b5a2b") + px(79, 41, 3, 3, "#f2d49b") + px(78, 40, 5, 1, "#c48a3a") + px(79, 44, 3, 3, "#3f7fbf");
  return s;
}

function ground() {
  return px(0, 54, GW, 10, "#6aaa4c") + px(0, 57, GW, 4, "#d9b98a") + px(0, 57, GW, 1, "#c4a274") +
    // 草のアクセント
    [3, 41, 52, 108, 121, 139, 151].map((x) => px(x, 62, 1, 1, "#4f8f3a") + px(x + 1, 61, 1, 1, "#4f8f3a")).join("") +
    // えさ皿
    px(42, 58, 5, 2, "#3f7fbf") + px(43, 57, 3, 1, "#c48a3a");
}

const sunPath = `M 6 50 Q 80 -14 154 50`;
const moonPath = `M 14 22 Q 80 -12 146 22`;
function sky() {
  const stars = [[12, 6], [30, 14], [47, 4], [66, 11], [88, 3], [104, 13], [122, 6], [140, 16], [152, 5], [20, 22], [75, 20], [131, 24]]
    .map(([x, y]) => px(x, y, 1, 1, "#ffffff")).join("");
  const cloud = (x, y) => px(x + 2, y, 8, 1, "#ffffff") + px(x, y + 1, 13, 2, "#ffffff") + px(x + 1, y + 3, 11, 1, "#e6f2fb");
  return {
    base: `<rect width="${GW}" height="${GH}" fill="${SKY[0][1]}">${anim("fill", SKY)}</rect>`,
    sun: `<g>${sprite(["..yyy..", ".yyyyy.", "yyyyyyy", "yyyyyyy", "yyyyyyy", ".yyyyy.", "..yyy.."], { y: "#ffd23f" }, -3, -3)}
      <animateMotion path="${sunPath}" keyPoints="0;0;1;1" keyTimes="0;${kt(5.6)};${kt(18.6)};1" calcMode="linear" dur="${DUR}s" repeatCount="indefinite"/></g>`,
    clouds: `<g opacity=".9">${anim("opacity", [[0, 0.15], [6, 0.15], [7, 0.9], [18, 0.9], [20, 0.15], [24, 0.15]])}
      <g>${cloud(0, 8)}<animateTransform attributeName="transform" type="translate" values="-20 0;170 0" dur="70s" repeatCount="indefinite"/></g>
      <g>${cloud(0, 18)}<animateTransform attributeName="transform" type="translate" values="60 0;170 0;-20 0;60 0" keyTimes="0;.45;.4501;1" dur="90s" repeatCount="indefinite"/></g></g>`,
    stars: `<g opacity="0">${anim("opacity", STARS)}${stars}</g>`,
    moon: `<g opacity="0">${anim("opacity", [[0, 1], [4.6, 1], [5.2, 0], [19.3, 0], [19.9, 1], [24, 1]])}
      <g>${sprite([".mmm.", "mmm..", "mm...", "mmm..", ".mmm."], { m: "#fff2b0" }, -2, -2)}
      <animateMotion path="${moonPath}" keyPoints="0.5;1;1;0;0.5" keyTimes="0;${kt(5)};${kt(19)};${kt(19.001)};1" calcMode="linear" dur="${DUR}s" repeatCount="indefinite"/></g></g>`,
  };
}

function butterfly() {
  const wings = (open) => open
    ? px(0, 0, 1, 1, "#ff8fc7") + px(2, 0, 1, 1, "#ff8fc7") + px(1, 1, 1, 1, "#2b1d14") + px(0, 1, 1, 1, "#ffd23f") + px(2, 1, 1, 1, "#ffd23f")
    : px(1, 0, 1, 1, "#ff8fc7") + px(1, 1, 1, 1, "#2b1d14");
  const pts = [[0, 78, 46], [10, 78, 46], [10.5, 94, 44], [11, 76, 47], [11.5, 96, 43], [12, 88, 45], [12.4, 110, 30], [24, 110, 30]];
  return `<g opacity="0">${showDuring([[9.9, 12.4]])}
  <animateTransform attributeName="transform" type="translate" values="${pts.map((p) => `${p[1]} ${p[2]}`).join(";")}" keyTimes="${pts.map((p) => kt(p[0])).join(";")}" dur="${DUR}s" repeatCount="indefinite"/>
  <g>${wings(true)}<animate attributeName="opacity" values="1;0" dur=".3s" calcMode="discrete" repeatCount="indefinite"/></g>
  <g opacity="0">${wings(false)}<animate attributeName="opacity" values="0;1" dur=".3s" calcMode="discrete" repeatCount="indefinite"/></g></g>`;
}

// ---------- タイムバー ----------
function timeBar() {
  const y0 = SCENE_H, L = 96, R = W - 32, TY = y0 + 40;
  const font = `font-family="ui-monospace,SFMono-Regular,Menlo,Consolas,monospace"`;
  const jp = `font-family="'Hiragino Sans','Yu Gothic UI','Meiryo',sans-serif"`;
  let s = `<rect x="0" y="${y0}" width="${W}" height="${BAR_H}" fill="#161b22"/>`;
  // 時計（1 時間ごとに切り替え）
  for (let h = 0; h < 24; h++)
    s += `<text x="24" y="${y0 + 27}" ${font} font-size="18" font-weight="700" fill="#e6edf3" opacity="0">${String(h).padStart(2, "0")}:00${showDuring([[h, h + 1]])}</text>`;
  for (const [a, b, t] of STATUS)
    s += `<text x="${L}" y="${y0 + 26}" ${jp} font-size="14" fill="#c9d1d9" opacity="0">${t}${showDuring([[a, b]])}</text>`;
  s += `<text x="${R}" y="${y0 + 26}" text-anchor="end" ${font} font-size="11" fill="#7d8590">uni-bit's cat · one day in ${DUR}s</text>`;
  // トラック（夜〜昼〜夜のグラデーション）
  s += `<defs><linearGradient id="day" x1="0" x2="1">${[[0, "#2a2f6b"], [0.25, "#f4a6a0"], [0.5, "#79c4f0"], [0.75, "#f39c5b"], [1, "#2a2f6b"]].map(([o, c]) => `<stop offset="${o}" stop-color="${c}"/>`).join("")}</linearGradient></defs>`;
  s += `<rect x="${L}" y="${TY}" width="${R - L}" height="6" fill="#30363d"/>`;
  s += `<rect x="${L}" y="${TY}" width="0" height="6" fill="url(#day)"><animate attributeName="width" values="0;${R - L}" dur="${DUR}s" repeatCount="indefinite"/></rect>`;
  for (let h = 0; h <= 24; h += 6) {
    const x = L + ((R - L) * h) / 24;
    s += `<rect x="${x - 1}" y="${TY + 9}" width="2" height="4" fill="#7d8590"/><text x="${x}" y="${TY + 21}" text-anchor="middle" ${font} font-size="9" fill="#7d8590">${h}</text>`;
  }
  // つまみ（ドット絵の肉球）
  const paw = sprite([".a.a.", "a.a.a", ".aaa.", "aaaaa", ".aaa."], { a: "#f7a1b0" }, 0, 0);
  s += `<g><animateTransform attributeName="transform" type="translate" values="${L - 7} ${TY - 5};${R - 7} ${TY - 5}" dur="${DUR}s" repeatCount="indefinite"/>
    <rect x="0" y="0" width="14" height="16" rx="3" fill="#ffffff"/><g transform="translate(2 3) scale(2)">${paw}</g></g>`;
  return s;
}

// ---------- 組み立て ----------
const sk = sky();
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="一軒家と畑と木のある場所で過ごす猫の一日。朝起きて、ごはんを食べ、畑を見回り、木かげで昼寝し、夕日を眺めて家に帰る">
<defs><clipPath id="card"><rect width="${W}" height="${H}" rx="12"/></clipPath></defs>
<g clip-path="url(#card)">
<g transform="scale(${S})" shape-rendering="crispEdges">
  ${sk.base}
  ${sk.sun}
  ${sk.clouds}
  ${hills()}
  ${ground()}
  ${field()}
  ${tree(116, 36, 9, 42, 56)}
  ${tree(148, 42, 6, 46, 56)}
  ${house()}
  ${butterfly()}
  ${catLayer()}
  <rect width="${GW}" height="${GH}" fill="#ff7a3c" opacity="0">${anim("opacity", DUSK)}</rect>
  <rect width="${GW}" height="${GH}" fill="#0b1030" opacity="0">${anim("opacity", NIGHT)}</rect>
  ${sk.stars}
  ${sk.moon}
  ${windowGlow()}
</g>
${timeBar()}
</g>
</svg>
`;
mkdirSync("assets", { recursive: true });
writeFileSync("assets/cat-day.svg", svg);
console.log(`assets/cat-day.svg ${(svg.length / 1024).toFixed(1)} KB`);
