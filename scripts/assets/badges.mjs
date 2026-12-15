import { writeFileSync } from "node:fs";
const OUT = process.argv[2];
const MONO = "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
// Drawn here rather than fetched from a badge service: the README of a tool
// that promises no third-party traffic should not make any.
const PILLS = [
  ["licence", "MIT", "#0aac23"],
  ["node", "24+", "#3a8ae0"],
  ["tests", "152 passing", "#0aac23"],
  ["access", "read-only", "#3a8ae0"],
  ["telemetry", "none", "#6f6f6f"],
];
const FS = 11.5, CH = FS * 0.62, PADX = 9, H = 22, GAP = 8;
let x = 0;
const parts = [];
for (const [key, val, colour] of PILLS) {
  const kw = key.length * CH + PADX * 2;
  const vw = val.length * CH + PADX * 2;
  parts.push(
    `<g transform="translate(${x.toFixed(1)},0)">` +
    `<rect width="${(kw + vw).toFixed(1)}" height="${H}" rx="5" fill="#2b2b2b"/>` +
    `<path d="M${kw.toFixed(1)} 0 h${(vw - 5).toFixed(1)} a5 5 0 0 1 5 5 v12 a5 5 0 0 1 -5 5 h${(-(vw - 5)).toFixed(1)} z" fill="${colour}" fill-opacity="0.18"/>` +
    `<text x="${(kw / 2).toFixed(1)}" y="15" text-anchor="middle" font-family="${MONO}" font-size="${FS}" fill="#a8a8a8">${key}</text>` +
    `<text x="${(kw + vw / 2).toFixed(1)}" y="15" text-anchor="middle" font-family="${MONO}" font-size="${FS}" fill="${colour}">${val}</text>` +
    `</g>`,
  );
  x += kw + vw + GAP;
}
const W = Math.ceil(x - GAP);
writeFileSync(`${OUT}/badges.svg`, `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="MIT licence, Node 24 or newer, 152 tests passing, read-only access, no telemetry">
  <title>MIT · Node 24+ · 152 tests passing · read-only · no telemetry</title>
  ${parts.join("\n  ")}
</svg>
`);
console.log("badges.svg", W);
