import { writeFileSync, mkdirSync } from "node:fs";
const OUT = process.argv[2];
mkdirSync(OUT, { recursive: true });

const MONO = "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
const SANS = "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";
const C = {
  plane: "#0b0b0b", card: "#171717", ring: "rgba(255,255,255,0.09)",
  ink: "#efefef", ink2: "#9c9c9c", ink3: "#6f6f6f",
  critical: "#dc3c3d", high: "#f18a59", medium: "#fbb315",
  bar: "#3a8ae0", track: "#1d3350",
};
const W = 880, CYCLE = 8;
const PAD = 28;

const tiles = [
  { mark: "\u25B2", colour: C.critical, label: "Critical", value: "4" },
  { mark: "\u25A0", colour: C.high, label: "High", value: "9" },
  { mark: "\u25CF", colour: C.medium, label: "Medium", value: "1" },
  { mark: "\u25AC", colour: "#0aac23", label: "Low", value: "0" },
];
const domains = [
  ["brightfold-example.net", 3],
  ["quillpress-example.net", 2],
  ["gmail.com", 1],
  ["outlook.com", 1],
];

/* banner */
const bannerY = 22, bannerH = 86;
const banner = `
  <rect x="${PAD}" y="${bannerY}" width="${W - PAD * 2}" height="${bannerH}" rx="9" fill="${C.card}"/>
  <path d="M${PAD + 1.5} ${bannerY + 9} v${bannerH - 18}" stroke="${C.medium}" stroke-width="3" stroke-linecap="round"/>
  <rect x="${PAD + 0.5}" y="${bannerY + 0.5}" width="${W - PAD * 2 - 1}" height="${bannerH - 1}" rx="8.5" fill="none" stroke="${C.ring}"/>
  <text x="${PAD + 20}" y="${bannerY + 26}" font-family="${SANS}" font-size="14.5" font-weight="600" fill="${C.ink}">Coverage first: this scan did not see everything</text>
  <text x="${PAD + 20}" y="${bannerY + 48}" font-family="${SANS}" font-size="12.5" fill="${C.ink2}">· Users not scanned: 2&#160;&#160;&#160;&#160;· Shared drives covered by membership only: 1</text>
  <text x="${PAD + 20}" y="${bannerY + 68}" font-family="${SANS}" font-size="12.5" fill="${C.ink2}">· Files whose permissions could not be read: 1</text>`;

/* hero number */
const heroY = bannerY + bannerH + 56;
const hero = `
  <text x="${PAD}" y="${heroY}" font-family="${SANS}" font-size="50" font-weight="600" fill="${C.ink}">12</text>
  <text x="${PAD + 70}" y="${heroY - 4}" font-family="${SANS}" font-size="14" fill="${C.ink2}">of 1,251 files are reachable by someone outside your organisation</text>`;

/* tiles */
const tileY = heroY + 24, tileH = 72, gap = 12;
const tileW = (W - PAD * 2 - gap * 3) / 4;
const tileSvg = tiles.map((t, i) => {
  const x = PAD + i * (tileW + gap);
  return `
  <rect x="${x}" y="${tileY}" width="${tileW}" height="${tileH}" rx="9" fill="${C.card}"/>
  <rect x="${x + 0.5}" y="${tileY + 0.5}" width="${tileW - 1}" height="${tileH - 1}" rx="8.5" fill="none" stroke="${C.ring}"/>
  <text x="${x + 17}" y="${tileY + 27}" font-family="${MONO}" font-size="11" fill="${t.colour}">${t.mark}</text>
  <text x="${x + 33}" y="${tileY + 27}" font-family="${SANS}" font-size="12.5" fill="${C.ink2}">${t.label}</text>
  <text x="${x + 17}" y="${tileY + 57}" font-family="${SANS}" font-size="26" font-weight="600" fill="${C.ink}">${t.value}</text>`;
}).join("");

/* bars */
const headY = tileY + tileH + 40;
const rowY0 = headY + 22, rowH = 26, barH = 10;
const nameW = 200, maxW = W - PAD * 2 - nameW - 44;
const max = Math.max(...domains.map(([, v]) => v));
const bars = domains.map(([name, value], i) => {
  const y = rowY0 + i * rowH;
  const x = PAD + nameW;
  const target = (value / max) * maxW;
  const begin = 0.25 + i * 0.12, end = begin + 0.75;
  const kt = [0, begin / CYCLE, end / CYCLE, 1].map((k) => k.toFixed(4)).join(";");
  return `
  <text x="${PAD}" y="${y + 9}" font-family="${SANS}" font-size="12.5" fill="${C.ink}">${name}</text>
  <rect x="${x}" y="${y}" width="${maxW}" height="${barH}" rx="4" fill="${C.track}" opacity="0.5"/>
  <rect x="${x}" y="${y}" width="${target.toFixed(1)}" height="${barH}" rx="4" fill="${C.bar}">
    <animate attributeName="width" dur="${CYCLE}s" repeatCount="indefinite" keyTimes="${kt}"
      calcMode="spline" keySplines="0 0 1 1;.2 .8 .2 1;0 0 1 1" values="0;0;${target.toFixed(1)};${target.toFixed(1)}"/>
  </rect>
  <text x="${x + maxW + 12}" y="${y + 9}" font-family="${MONO}" font-size="12" fill="${C.ink2}">${value}
    <animate attributeName="opacity" dur="${CYCLE}s" repeatCount="indefinite" calcMode="discrete"
      keyTimes="0;${(end / CYCLE).toFixed(4)};1" values="0;1;1"/>
  </text>`;
}).join("");

const H = rowY0 + domains.length * rowH + 34;
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="The report: a coverage banner, twelve of 1251 files exposed, four critical, nine high, one medium, no low, and the outside domains they are shared with">
  <title>What the report says</title>
  <rect width="${W}" height="${H}" rx="12" fill="${C.plane}"/>
  <rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="11.5" fill="none" stroke="${C.ring}"/>
  ${banner}
  ${hero}
  ${tileSvg}
  <text x="${PAD}" y="${headY}" font-family="${SANS}" font-size="11.5" letter-spacing="0.5" fill="${C.ink3}">OUTSIDE DOMAINS, BY FILES SHARED</text>
  ${bars}
</svg>
`;
writeFileSync(`${OUT}/report.svg`, svg);
console.log("report.svg", svg.length, "h", H);
