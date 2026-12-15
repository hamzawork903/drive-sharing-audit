import { writeFileSync, mkdirSync } from "node:fs";
const OUT = process.argv[2];
mkdirSync(OUT, { recursive: true });

const MONO = "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
const SANS = "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";
const C = {
  card: "#141414", chrome: "#1d1d1d", ring: "rgba(255,255,255,0.09)",
  ink: "#efefef", dim: "#c3c3c3", ink2: "#9c9c9c", ink3: "#6f6f6f",
  critical: "#dc3c3d", high: "#f18a59", medium: "#fbb315", good: "#0aac23",
  path: "#79b8f3", prompt: "#0aac23",
};
const esc = (s) => s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

const FS = 13, CH = FS * 0.6, LH = 19.5;
const X = 26, Y0 = 72, W = 880;
const CMD = "node dist/cli/main.js domain";
const CYCLE = 15;
const TYPE_START = 0.5, TYPE_PER = 0.055;
const typeEnd = TYPE_START + CMD.length * TYPE_PER;

// stdout lines, exactly as the CLI prints them
const LINES = [
  [["Scanning the whole domain as admin@northwind-example.com.", C.dim]],
  [["- directory", C.ink2]],
  [["- my-drive", C.ink2]],
  [["  1000 files so far", C.ink3]],
  [["  ! sam.doyle@northwind-example.com: suspended", C.medium]],
  [["- shared-drives", C.ink2]],
  [],
  [["12 of 1251 files are reachable from outside.", C.ink]],
  [["  critical 4", C.critical], [" · ", C.ink3], ["high 9", C.high], [" · ", C.ink3], ["medium 1", C.medium]],
  [["  This scan did not see everything; the report explains what it missed.", C.ink3]],
  [],
  [["Report: ", C.ink2], ["reports/scan-1.html", C.path]],
  [["CSV:    ", C.ink2], ["reports/scan-1.csv", C.path]],
];

const LINE_START = typeEnd + 0.55, LINE_STEP = 0.42;
const H = Math.round(Y0 + LINES.length * LH + 30);

function fadeIn(t) {
  const k = (t / CYCLE);
  return `<animate attributeName="opacity" dur="${CYCLE}s" repeatCount="indefinite" calcMode="discrete"` +
    ` keyTimes="0;${k.toFixed(4)};1" values="0;1;1"/>`;
}

const body = LINES.map((spans, i) => {
  if (spans.length === 0) return "";
  const y = Y0 + i * LH;
  let x = X;
  const tspans = spans.map(([txt, fill]) => {
    const shown = esc(txt).replace(/^ +/, (run) => "&#160;".repeat(run.length));
    const s = `<tspan x="${x.toFixed(1)}" fill="${fill}">${shown}</tspan>`;
    x += txt.length * CH;
    return s;
  }).join("");
  const weight = i === 7 ? ' font-weight="600"' : "";
  return `<text y="${y}" font-family="${MONO}" font-size="${FS}"${weight}>${tspans}${fadeIn(LINE_START + i * LINE_STEP)}</text>`;
}).join("\n  ");

// typewriter: the clip grows one character at a time
const steps = Array.from({ length: CMD.length + 1 }, (_, i) => (i * CH).toFixed(1)).join(";");
const keyTimes = Array.from({ length: CMD.length + 1 }, (_, i) =>
  ((TYPE_START + i * TYPE_PER) / CYCLE).toFixed(5)).join(";");
const cmdX = X + 2 * CH;

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="A terminal running a domain scan: twelve of 1251 files reachable from outside, four critical, nine high, one medium">
  <title>A domain scan, start to finish</title>
  <defs>
    <clipPath id="type"><rect x="${cmdX}" y="30" width="${(CMD.length * CH).toFixed(1)}" height="26">
      <animate attributeName="width" dur="${CYCLE}s" repeatCount="indefinite" calcMode="discrete"
        keyTimes="0;${keyTimes};1" values="0;${steps};${(CMD.length * CH).toFixed(1)}"/>
    </rect></clipPath>
  </defs>
  <rect width="${W}" height="${H}" rx="12" fill="${C.card}"/>
  <rect x="0" y="0" width="${W}" height="34" rx="12" fill="${C.chrome}"/>
  <rect x="0" y="22" width="${W}" height="12" fill="${C.chrome}"/>
  <circle cx="20" cy="17" r="5" fill="#f05c4e"/><circle cx="38" cy="17" r="5" fill="#f2b937"/><circle cx="56" cy="17" r="5" fill="#4ec44a"/>
  <text x="${W / 2}" y="21" text-anchor="middle" font-family="${SANS}" font-size="11.5" fill="${C.ink3}">drive-sharing-audit — domain scan</text>
  <rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="11.5" fill="none" stroke="${C.ring}"/>

  <text x="${X}" y="52" font-family="${MONO}" font-size="${FS}" fill="${C.prompt}">$</text>
  <g clip-path="url(#type)">
    <text x="${cmdX}" y="52" font-family="${MONO}" font-size="${FS}" fill="${C.ink}">${esc(CMD)}</text>
  </g>
  <rect y="41" width="${(CH + 1).toFixed(1)}" height="15" fill="${C.ink2}" x="${(cmdX + CMD.length * CH).toFixed(1)}">
    <animate attributeName="x" dur="${CYCLE}s" repeatCount="indefinite" calcMode="discrete"
      keyTimes="0;${keyTimes};1"
      values="${Array.from({ length: CMD.length + 1 }, (_, i) => (cmdX + i * CH).toFixed(1)).join(";")};${(cmdX + CMD.length * CH).toFixed(1)}"/>
    <animate attributeName="opacity" dur="1.1s" repeatCount="indefinite" calcMode="discrete"
      keyTimes="0;0.5;1" values="1;0.15;1"/>
  </rect>

  ${body}
</svg>
`;
writeFileSync(`${OUT}/scan.svg`, svg);
console.log("scan.svg", svg.length, "h", H);
