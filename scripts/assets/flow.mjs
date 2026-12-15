import { writeFileSync, mkdirSync } from "node:fs";
const OUT = process.argv[2];
mkdirSync(OUT, { recursive: true });

const MONO = "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
const SANS = "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";
const C = {
  plane: "#0b0b0b", card: "#171717", ring: "rgba(255,255,255,0.09)",
  ink: "#efefef", ink2: "#9c9c9c", ink3: "#6f6f6f",
  line: "#2f2f2f", flow: "#5ab0ff", good: "#0aac23", critical: "#dc3c3d",
};

// One box per stage of a scan. The labels are the real module names, so the
// figure stays true to the code rather than drifting into marketing.
const STAGES = [
  { title: "Sign in", sub: "OAuth or\nservice account", note: "read-only scopes" },
  { title: "Who works here", sub: "Admin SDK\ndirectory", note: "active + departed" },
  { title: "Files + sharing", sub: "Drive API\npermissions", note: "quota budgeted" },
  { title: "Classify", sub: "pure function\nno I/O", note: "severity banded" },
  { title: "Report", sub: "HTML + CSV\nself-contained", note: "coverage first" },
];

const W = 880, PAD = 24;
const GAP = 18;
const BOX_W = (W - PAD * 2 - GAP * (STAGES.length - 1)) / STAGES.length;
const BOX_Y = 56, BOX_H = 104;
const CYCLE = 7;

const boxes = STAGES.map((s, i) => {
  const x = PAD + i * (BOX_W + GAP);
  const lines = s.sub.split("\n");
  const sub = lines
    .map((l, k) => `<tspan x="${(x + BOX_W / 2).toFixed(1)}" dy="${k === 0 ? 0 : 14}">${l}</tspan>`)
    .join("");
  // Each box lights its border as the pulse reaches it.
  const t = (0.15 + i * 1.05) / CYCLE;
  return `
  <rect x="${x.toFixed(1)}" y="${BOX_Y}" width="${BOX_W.toFixed(1)}" height="${BOX_H}" rx="9" fill="${C.card}"/>
  <rect x="${(x + 0.5).toFixed(1)}" y="${BOX_Y + 0.5}" width="${(BOX_W - 1).toFixed(1)}" height="${BOX_H - 1}" rx="8.5" fill="none" stroke="${C.ring}">
    <animate attributeName="stroke" dur="${CYCLE}s" repeatCount="indefinite" calcMode="discrete"
      keyTimes="0;${t.toFixed(4)};${(t + 0.1).toFixed(4)};1" values="${C.ring};${C.flow};${C.ring};${C.ring}"/>
  </rect>
  <text x="${(x + BOX_W / 2).toFixed(1)}" y="${BOX_Y + 28}" text-anchor="middle" font-family="${SANS}" font-size="13.5" font-weight="600" fill="${C.ink}">${s.title}</text>
  <text x="${(x + BOX_W / 2).toFixed(1)}" y="${BOX_Y + 50}" text-anchor="middle" font-family="${SANS}" font-size="11.5" fill="${C.ink2}">${sub}</text>
  <text x="${(x + BOX_W / 2).toFixed(1)}" y="${BOX_Y + 90}" text-anchor="middle" font-family="${MONO}" font-size="10" fill="${C.ink3}">${s.note}</text>`;
}).join("");

// Connectors, each with a dot that travels it once per cycle.
const links = STAGES.slice(0, -1).map((_, i) => {
  const x1 = PAD + i * (BOX_W + GAP) + BOX_W;
  const x2 = x1 + GAP;
  const y = BOX_Y + BOX_H / 2;
  const begin = (0.55 + i * 1.05).toFixed(2);
  return `
  <path d="M${x1.toFixed(1)} ${y} H${x2.toFixed(1)}" stroke="${C.line}" stroke-width="2"/>
  <circle cx="${x1.toFixed(1)}" cy="${y}" r="3" fill="${C.flow}" opacity="0">
    <animate attributeName="cx" dur="${CYCLE}s" begin="${begin}s" repeatCount="indefinite"
      keyTimes="0;0.07;1" values="${x1.toFixed(1)};${x2.toFixed(1)};${x2.toFixed(1)}"/>
    <animate attributeName="opacity" dur="${CYCLE}s" begin="${begin}s" repeatCount="indefinite"
      keyTimes="0;0.01;0.07;0.08;1" values="0;1;1;0;0"/>
  </circle>`;
}).join("");

const H = BOX_Y + BOX_H + 54;
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="How a scan runs: sign in with read-only scopes, read the directory, read files and their sharing, classify with a pure function, write an HTML and CSV report">
  <title>How a scan runs</title>
  <rect width="${W}" height="${H}" rx="12" fill="${C.plane}"/>
  <rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="11.5" fill="none" stroke="${C.ring}"/>
  <text x="${PAD}" y="32" font-family="${SANS}" font-size="11.5" letter-spacing="0.5" fill="${C.ink3}">HOW A SCAN RUNS</text>
  ${links}
  ${boxes}
  <text x="${PAD}" y="${H - 20}" font-family="${MONO}" font-size="11" fill="${C.ink3}">nothing leaves your machine except calls to Google &#160;·&#160; no file content is read &#160;·&#160; no write scope is ever requested</text>
</svg>
`;
writeFileSync(`${OUT}/flow.svg`, svg);
console.log("flow.svg", H);
