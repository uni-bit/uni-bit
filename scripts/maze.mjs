// Contribution Maze — GitHub の草グラフを迷路にして、ボールを転がす SVG を生成する。
// 使い方: GITHUB_TOKEN=... node scripts/maze.mjs [user]
// 出力: assets/maze-dark.svg, assets/maze-light.svg
import { writeFileSync, mkdirSync } from "node:fs";

const USER = process.argv[2] || process.env.GH_USER || "uni-bit";
const TOKEN = process.env.GITHUB_TOKEN;
if (!TOKEN) throw new Error("GITHUB_TOKEN が必要です");

// ---------- データ取得 ----------
const query = `query($login:String!){user(login:$login){contributionsCollection{contributionCalendar{
  totalContributions weeks{contributionDays{date contributionCount contributionLevel weekday}}}}}}`;
const res = await fetch("https://api.github.com/graphql", {
  method: "POST",
  headers: { Authorization: `bearer ${TOKEN}`, "Content-Type": "application/json" },
  body: JSON.stringify({ query, variables: { login: USER } }),
});
const json = await res.json();
if (json.errors) throw new Error(JSON.stringify(json.errors));
const cal = json.data.user.contributionsCollection.contributionCalendar;

const LEVEL = { NONE: 0, FIRST_QUARTILE: 1, SECOND_QUARTILE: 2, THIRD_QUARTILE: 3, FOURTH_QUARTILE: 4 };
const cells = new Map(); // "x,y" -> {x,y,level,count,date}
const order = [];
cal.weeks.forEach((w, x) =>
  w.contributionDays.forEach((d) => {
    const c = { x, y: d.weekday, level: LEVEL[d.contributionLevel], count: d.contributionCount, date: d.date };
    cells.set(`${x},${c.y}`, c);
    order.push(c);
  })
);
const COLS = cal.weeks.length;
const start = order[0];
const goal = order[order.length - 1]; // 今日

// ---------- 迷路生成（日付シードの DFS） ----------
function mulberry32(a) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const seed = [...goal.date].reduce((h, ch) => Math.imul(h ^ ch.charCodeAt(0), 16777619), 2166136261);
const rand = mulberry32(seed);

const key = (c) => `${c.x},${c.y}`;
const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const nb = (c) => DIRS.map(([dx, dy]) => cells.get(`${c.x + dx},${c.y + dy}`)).filter(Boolean);
const open = new Set(); // 通路 "a|b"
const edge = (a, b) => (key(a) < key(b) ? `${key(a)}|${key(b)}` : `${key(b)}|${key(a)}`);

const seen = new Set([key(start)]);
const stack = [start];
while (stack.length) {
  const cur = stack[stack.length - 1];
  const cand = nb(cur).filter((n) => !seen.has(key(n)));
  if (!cand.length) { stack.pop(); continue; }
  const next = cand[Math.floor(rand() * cand.length)];
  open.add(edge(cur, next));
  seen.add(key(next));
  stack.push(next);
}

// ---------- 解（スタート → 今日） ----------
const prev = new Map([[key(start), null]]);
const q = [start];
while (q.length) {
  const cur = q.shift();
  if (cur === goal) break;
  for (const n of nb(cur)) if (!prev.has(key(n)) && open.has(edge(cur, n))) { prev.set(key(n), cur); q.push(n); }
}
const path = [];
for (let c = goal; c; c = prev.get(key(c))) path.unshift(c);

// ---------- 描画 ----------
const P = 16, T = 12, PADX = 24, TOP = 56, BOTTOM = 40;
const W = PADX * 2 + COLS * P, H = TOP + 7 * P + BOTTOM;
const cx = (c) => PADX + c.x * P + P / 2, cy = (c) => TOP + c.y * P + P / 2;
const MOVE = 0.88; // 周期のうちボールが転がる割合
const SEC_PER_CELL = 0.11;
const DUR = +((path.length * SEC_PER_CELL) / MOVE).toFixed(2);
const pathLen = (path.length - 1) * P;
const routeD = path.map((c, i) => `${i ? "L" : "M"}${cx(c)} ${cy(c)}`).join("");

function wallsD() {
  const segs = [];
  const line = (x1, y1, x2, y2) => segs.push(`M${x1} ${y1}L${x2} ${y2}`);
  for (const c of order) {
    const x0 = PADX + c.x * P, y0 = TOP + c.y * P;
    const r = cells.get(`${c.x + 1},${c.y}`), b = cells.get(`${c.x},${c.y + 1}`);
    if (!r || !open.has(edge(c, r))) line(x0 + P, y0, x0 + P, y0 + P);
    if (!b || !open.has(edge(c, b))) line(x0, y0 + P, x0 + P, y0 + P);
    if (!cells.get(`${c.x - 1},${c.y}`)) line(x0, y0, x0, y0 + P);
    if (!cells.get(`${c.x},${c.y - 1}`)) line(x0, y0, x0 + P, y0);
  }
  return segs.join("");
}
const WALLS = wallsD();

const THEMES = {
  dark: {
    bg: "#0d1117", border: "#30363d", text: "#e6edf3", sub: "#7d8590",
    tiles: ["#161b22", "#0e4429", "#006d32", "#26a641", "#39d353"],
    wall: "#8b949e", wallShadow: "#010409", accent: "#f2b33d", hole: "#010409",
  },
  light: {
    bg: "#ffffff", border: "#d0d7de", text: "#1f2328", sub: "#656d76",
    tiles: ["#ebedf0", "#9be9a8", "#40c463", "#30a14e", "#216e39"],
    wall: "#57606a", wallShadow: "#d0d7de", accent: "#d97706", hole: "#1f2328",
  },
};

const f = (n) => +n.toFixed(4);
function render(th) {
  const tiles = order
    .map((c) => `<rect x="${cx(c) - T / 2}" y="${cy(c) - T / 2}" width="${T}" height="${T}" rx="2.5" fill="${th.tiles[c.level]}"/>`)
    .join("");

  const lit = path
    .map((c, i) => {
      const t = Math.max(0.001, (MOVE * i) / (path.length - 1));
      return `<rect x="${cx(c) - T / 2}" y="${cy(c) - T / 2}" width="${T}" height="${T}" rx="2.5" fill="${th.accent}" opacity="0"><animate attributeName="opacity" values="0;0;.55;.55;0" keyTimes="0;${f(t)};${f(t + 0.006)};.97;1" dur="${DUR}s" repeatCount="indefinite"/></rect>`;
    })
    .join("");

  const font = `font-family="ui-monospace,SFMono-Regular,Menlo,Consolas,monospace"`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${USER} の草グラフ迷路。ボールが一年前から今日まで転がる">
<defs>
  <radialGradient id="ball" cx="35%" cy="30%" r="70%"><stop offset="0" stop-color="#ffffff"/><stop offset=".45" stop-color="#c9d1d9"/><stop offset="1" stop-color="#57606a"/></radialGradient>
  <filter id="glow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="2.2"/></filter>
</defs>
<rect x=".5" y=".5" width="${W - 1}" height="${H - 1}" rx="10" fill="${th.bg}" stroke="${th.border}"/>
<text x="${PADX}" y="30" ${font} font-size="17" font-weight="700" fill="${th.text}">uni-bit<tspan fill="${th.accent}">.</tspan></text>
<text x="${PADX}" y="45" ${font} font-size="10.5" fill="${th.sub}">tilt the grass, roll the ball.</text>
<text x="${W - PADX}" y="30" text-anchor="end" ${font} font-size="11" fill="${th.text}">${cal.totalContributions} contributions</text>
<text x="${W - PADX}" y="45" text-anchor="end" ${font} font-size="10.5" fill="${th.sub}">${start.date} → ${goal.date}</text>
${tiles}
${lit}
<path d="${routeD}" fill="none" stroke="${th.accent}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="${pathLen} ${pathLen}" stroke-dashoffset="${pathLen}" opacity=".9"><animate attributeName="stroke-dashoffset" values="${pathLen};0;0;${pathLen}" keyTimes="0;${MOVE};.97;1" dur="${DUR}s" repeatCount="indefinite"/></path>
<g transform="translate(1 1.2)"><path d="${WALLS}" stroke="${th.wallShadow}" stroke-width="2.4" stroke-linecap="round" fill="none"/></g>
<path d="${WALLS}" stroke="${th.wall}" stroke-width="2" stroke-linecap="round" fill="none"/>
<circle cx="${cx(goal)}" cy="${cy(goal)}" r="4.6" fill="${th.hole}" stroke="${th.accent}" stroke-width="1.2"/>
<g>
  <animateMotion path="${routeD.replace(/(\d+(?:\.\d+)?) (\d+(?:\.\d+)?)/g, (_, a, b) => `${a - cx(start)} ${b - cy(start)}`)}" keyPoints="0;1;1" keyTimes="0;${MOVE};1" calcMode="linear" dur="${DUR}s" repeatCount="indefinite"/>
  <circle cx="${cx(start)}" cy="${cy(start)}" r="6" fill="${th.accent}" opacity=".35" filter="url(#glow)"><animate attributeName="opacity" values=".35;.35;0;0" keyTimes="0;${MOVE};${MOVE + 0.03};1" dur="${DUR}s" repeatCount="indefinite"/></circle>
  <circle cx="${cx(start)}" cy="${cy(start)}" r="5" fill="url(#ball)"><animate attributeName="r" values="5;5;0;0" keyTimes="0;${MOVE};${MOVE + 0.03};1" dur="${DUR}s" repeatCount="indefinite"/></circle>
</g>
<text x="${PADX}" y="${H - 16}" ${font} font-size="10" fill="${th.sub}">● START ${start.date}</text>
<text x="${W - PADX}" y="${H - 16}" text-anchor="end" ${font} font-size="10" fill="${th.sub}">today ◎ GOAL · ${path.length} steps · regenerated daily</text>
</svg>
`;
}

mkdirSync("assets", { recursive: true });
for (const [name, th] of Object.entries(THEMES)) writeFileSync(`assets/maze-${name}.svg`, render(th));
console.log(`total=${cal.totalContributions} cells=${order.length} path=${path.length} dur=${DUR}s`);
