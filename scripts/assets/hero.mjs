import { writeFileSync, mkdirSync } from "node:fs";

const OUT = process.argv[2];
mkdirSync(OUT, { recursive: true });

const C = {
  plane: "#0b0b0b",
  card: "#141414",
  ring: "rgba(255,255,255,0.09)",
  ink: "#efefef",
  ink2: "#9c9c9c",
  ink3: "#6f6f6f",
  cell: "#272727",
  critical: "#dc3c3d",
  high: "#f18a59",
  medium: "#fbb315",
  good: "#0aac23",
  bar: "#3a8ae0",
  track: "#1f3f66",
};
const MONO = "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
const SANS = "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";

/* ------------------------------------------------------------------ hero */

const W = 880, H = 212;
const CYCLE = 9;            // seconds
const SWEEP_END = 5.6;      // sweep finishes here
const COLS = 56, ROWS = 3, PITCH = 14, CELL = 9;
const GX = 48, GY = 126;

// 12 exposed of 168 cells: 4 critical, 7 high, 1 medium — the sample's shape.
const lit = [
  [0, 6, C.high], [0, 17, C.critical], [0, 31, C.high], [0, 44, C.high],
  [1, 3, C.critical], [1, 21, C.high], [1, 28, C.medium], [1, 39, C.critical], [1, 50, C.high],
  [2, 11, C.high], [2, 25, C.critical], [2, 47, C.high],
];
const litAt = new Map(lit.map(([r, c, col]) => [`${r},${c}`, col]));

const cells = [];
for (let r = 0; r < ROWS; r += 1) {
  for (let c = 0; c < COLS; c += 1) {
    const x = GX + c * PITCH;
    const y = GY + r * PITCH;
    const colour = litAt.get(`${r},${c}`);
    if (!colour) {
      cells.push(`<rect x="${x}" y="${y}" width="${CELL}" height="${CELL}" rx="2" fill="${C.cell}"/>`);
      continue;
    }
    // The cell changes colour at the moment the sweep passes over it.
    const t = ((x - GX + CELL / 2) / (COLS * PITCH)) * SWEEP_END + 0.15;
    const k = (t / CYCLE).toFixed(4);
    cells.push(
      `<rect x="${x}" y="${y}" width="${CELL}" height="${CELL}" rx="2" fill="${colour}">` +
      `<animate attributeName="fill" dur="${CYCLE}s" repeatCount="indefinite" calcMode="discrete"` +
      ` keyTimes="0;${k};1" values="${C.cell};${colour};${colour}"/>` +
      `</rect>`,
    );
  }
}

const capAt = (SWEEP_END + 0.25) / CYCLE;
const hero = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="drive-sharing-audit: a scan sweeping across a grid of files, lighting up the twelve that are reachable from outside">
  <title>drive-sharing-audit</title>
  <defs>
    <linearGradient id="sweep" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#5ab0ff" stop-opacity="0"/>
      <stop offset="0.72" stop-color="#5ab0ff" stop-opacity="0.16"/>
      <stop offset="1" stop-color="#9ad4ff" stop-opacity="0.75"/>
    </linearGradient>
  </defs>
  <rect width="${W}" height="${H}" rx="14" fill="${C.card}"/>
  <rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="13.5" fill="none" stroke="${C.ring}"/>

  <text x="${GX}" y="60" font-family="${SANS}" font-size="31" font-weight="600" fill="${C.ink}">drive-sharing-audit</text>
  <text x="${GX}" y="86" font-family="${SANS}" font-size="14.5" fill="${C.ink2}">Who can actually reach your Google Drive files?</text>
  <text x="${GX}" y="108" font-family="${MONO}" font-size="11.5" fill="${C.ink3}" letter-spacing="0.4">read-only&#160;&#160;·&#160;&#160;self-hosted&#160;&#160;·&#160;&#160;no telemetry&#160;&#160;·&#160;&#160;MIT</text>

  <g>${cells.join("")}</g>

  <g opacity="1">
    <rect x="0" y="${GY - 7}" width="46" height="${ROWS * PITCH}" fill="url(#sweep)" opacity="0">
      <animate attributeName="x" dur="${CYCLE}s" repeatCount="indefinite"
        keyTimes="0;${(SWEEP_END / CYCLE).toFixed(3)};1" values="${GX - 46};${GX + COLS * PITCH};${GX + COLS * PITCH}"/>
      <animate attributeName="opacity" dur="${CYCLE}s" repeatCount="indefinite"
        keyTimes="0;${((SWEEP_END - 0.4) / CYCLE).toFixed(3)};${(SWEEP_END / CYCLE).toFixed(3)};1" values="1;1;0;0"/>
    </rect>
  </g>

  <text x="${GX}" y="190" font-family="${MONO}" font-size="12" fill="${C.ink2}">
    12 of 1,251 files are reachable from outside
    <animate attributeName="opacity" dur="${CYCLE}s" repeatCount="indefinite"
      keyTimes="0;${capAt.toFixed(3)};${(capAt + 0.04).toFixed(3)};1" values="0;0;1;1"/>
  </text>
  <g transform="translate(${GX + 372},182)">
    <animate attributeName="opacity" dur="${CYCLE}s" repeatCount="indefinite"
      keyTimes="0;${(capAt + 0.03).toFixed(3)};${(capAt + 0.07).toFixed(3)};1" values="0;0;1;1"/>
    <text x="0" y="8" font-family="${MONO}" font-size="11" fill="${C.critical}">&#9650;</text>
    <text x="14" y="8" font-family="${MONO}" font-size="12" fill="${C.ink3}">4 critical</text>
    <text x="86" y="8" font-family="${MONO}" font-size="11" fill="${C.high}">&#9632;</text>
    <text x="100" y="8" font-family="${MONO}" font-size="12" fill="${C.ink3}">9 high</text>
    <text x="158" y="8" font-family="${MONO}" font-size="11" fill="${C.medium}">&#9679;</text>
    <text x="172" y="8" font-family="${MONO}" font-size="12" fill="${C.ink3}">1 medium</text>
  </g>
</svg>
`;
writeFileSync(`${OUT}/hero.svg`, hero);
console.log("hero.svg", hero.length);
