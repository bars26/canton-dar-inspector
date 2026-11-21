// Draws the three article charts as standalone SVG files from research/data.
// Usage: node research/charts.mjs  → research/charts/*.svg
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";

const data = new URL("./data/", import.meta.url);
const rows = readFileSync(new URL("versions.csv", data), "utf8").trim().split("\n").map((l) => l.split(","));
const head = rows.shift();
const col = Object.fromEntries(head.map((h, i) => [h, i]));
const summary = JSON.parse(readFileSync(new URL("summary.json", data)));

const W = 1200, H = 675;
const C = { surface: "#fcfcfb", text: "#0b0b0b", text2: "#52514e", muted: "#8a8985", grid: "#e6e5e1",
  s1: "#2a78d6", s2: "#eb6834", rebuild: "#c9c8c3" };
const font = `font-family="Inter, -apple-system, 'Segoe UI', Helvetica, Arial, sans-serif"`;
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;");
const svg = (title, subtitle, body) => `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" ${font}>
<rect width="${W}" height="${H}" fill="${C.surface}"/>
<text x="56" y="64" font-size="30" font-weight="650" fill="${C.text}">${esc(title)}</text>
<text x="56" y="100" font-size="19" fill="${C.text2}">${esc(subtitle)}</text>
${body}
<text x="56" y="${H - 24}" font-size="15" fill="${C.muted}">Source: all DARs in github.com/canton-network/splice (daml/dars), decoded with Canton DAR Inspector</text>
</svg>`;

const out = new URL("./charts/", import.meta.url);
mkdirSync(out, { recursive: true });

// 1. splice-amulet templates and choices per version
{
  const amu = rows.filter((r) => r[col.package] === "splice-amulet");
  const x0 = 110, x1 = W - 150, y0 = H - 110, y1 = 150, max = 130;
  const X = (i) => x0 + (i / (amu.length - 1)) * (x1 - x0);
  const Y = (v) => y0 - (v / max) * (y0 - y1);
  let g = "";
  for (let v = 0; v <= 120; v += 30) g += `<line x1="${x0}" x2="${x1}" y1="${Y(v)}" y2="${Y(v)}" stroke="${C.grid}" stroke-width="1"/><text x="${x0 - 14}" y="${Y(v) + 6}" font-size="16" fill="${C.text2}" text-anchor="end">${v}</text>`;
  amu.forEach((r, i) => { if ((i % 3 === 0 && i < amu.length - 2) || i === amu.length - 1) g += `<text x="${X(i)}" y="${y0 + 30}" font-size="15" fill="${C.text2}" text-anchor="middle">${r[col.version]}</text>`; });
  g += `<text x="${(x0 + x1) / 2}" y="${y0 + 58}" font-size="16" fill="${C.text2}" text-anchor="middle">splice-amulet version</text>`;
  const line = (k, color, label) => {
    const pts = amu.map((r, i) => `${X(i).toFixed(1)},${Y(+r[col[k]]).toFixed(1)}`).join(" ");
    const last = +amu.at(-1)[col[k]], first = +amu[0][col[k]];
    return `<polyline points="${pts}" fill="none" stroke="${color}" stroke-width="3" stroke-linejoin="round"/>` +
      amu.map((r, i) => `<circle cx="${X(i)}" cy="${Y(+r[col[k]])}" r="4.5" fill="${color}" stroke="${C.surface}" stroke-width="2"/>`).join("") +
      `<text x="${X(0) + 10}" y="${Y(first) - 14}" font-size="17" fill="${C.text}">${first}</text>` +
      `<text x="${x1 + 14}" y="${Y(last) + 6}" font-size="18" font-weight="650" fill="${C.text}">${last} ${label}</text>`;
  };
  g += line("choices", C.s2, "choices") + line("templates", C.s1, "templates");
  writeFileSync(new URL("1-amulet-growth.svg", out), svg("Canton Coin's main package kept growing",
    "Templates and choices in splice-amulet, 0.1.0 (Sep 2024) to 0.1.25 (Oct 2026). Nothing was removed along the way.", g));
}

// 2. own changes vs rebuilds per package
{
  const fams = Object.entries(summary).filter(([, s]) => s.pairs >= 9).sort((a, b) => b[1].pairs - a[1].pairs);
  const x0 = 360, x1 = W - 120, top = 170, bh = 34, gap = 16, max = 32;
  const X = (v) => x0 + (v / max) * (x1 - x0);
  let g = `<rect x="${x0}" y="128" width="16" height="16" rx="3" fill="${C.s1}"/><text x="${x0 + 24}" y="142" font-size="17" fill="${C.text}">changes its own templates, choices or types</text>
<rect x="${x0 + 400}" y="128" width="16" height="16" rx="3" fill="${C.rebuild}"/><text x="${x0 + 424}" y="142" font-size="17" fill="${C.text}">rebuild only</text>`;
  fams.forEach(([name, s], i) => {
    const y = top + i * (bh + gap), own = s.pairs - s.depOnlyPairs;
    g += `<text x="${x0 - 16}" y="${y + bh / 2 + 6}" font-size="17" fill="${C.text}" text-anchor="end">${name}</text>`;
    if (own) g += `<rect x="${x0}" y="${y}" width="${X(own) - x0}" height="${bh}" rx="4" fill="${C.s1}"/>`;
    g += `<rect x="${X(own) + (own ? 2 : 0)}" y="${y}" width="${X(s.pairs) - X(own) - (own ? 2 : 0)}" height="${bh}" rx="4" fill="${C.rebuild}"/>`;
    g += `<text x="${X(s.pairs) + 10}" y="${y + bh / 2 + 6}" font-size="16" fill="${C.text2}">${own} of ${s.pairs}</text>`;
  });
  const tot = Object.values(summary).reduce((a, s) => [a[0] + s.pairs, a[1] + s.depOnlyPairs], [0, 0]);
  writeFileSync(new URL("2-rebuilds.svg", out), svg("Three out of four new versions change nothing of their own",
    `New versions per package (8 with the most). Across all packages: ${tot[1]} of ${tot[0]} are rebuilds.`, g));
}

// 3. token standard interfaces implemented by splice-amulet
{
  const amu = rows.filter((r) => r[col.package] === "splice-amulet");
  const n = (r) => (r[col.token_standard_interfaces_implemented] ? r[col.token_standard_interfaces_implemented].split(" ").length : 0);
  const v1 = (r) => (r[col.token_standard_interfaces_implemented] || "").split(" ").filter((x) => /V1\./.test(x)).length;
  const x0 = 110, x1 = W - 80, y0 = H - 110, y1 = 170, max = 14;
  const slot = (x1 - x0) / amu.length, bw = slot - 6;
  const Y = (v) => y0 - (v / max) * (y0 - y1);
  let g = `<rect x="${x0}" y="128" width="16" height="16" rx="3" fill="${C.s1}"/><text x="${x0 + 24}" y="142" font-size="17" fill="${C.text}">V1 interfaces</text>
<rect x="${x0 + 170}" y="128" width="16" height="16" rx="3" fill="${C.s2}"/><text x="${x0 + 194}" y="142" font-size="17" fill="${C.text}">V2 interfaces</text>`;
  for (let v = 0; v <= 12; v += 4) g += `<line x1="${x0}" x2="${x1}" y1="${Y(v)}" y2="${Y(v)}" stroke="${C.grid}"/><text x="${x0 - 14}" y="${Y(v) + 6}" font-size="16" fill="${C.text2}" text-anchor="end">${v}</text>`;
  amu.forEach((r, i) => {
    const x = x0 + i * slot + 3, a = v1(r), b = n(r) - a;
    if (a) g += `<rect x="${x}" y="${Y(a)}" width="${bw}" height="${y0 - Y(a)}" rx="3" fill="${C.s1}"/>`;
    if (b) g += `<rect x="${x}" y="${Y(a + b)}" width="${bw}" height="${Y(a) - Y(a + b) - 2}" rx="3" fill="${C.s2}"/>`;
    if ((i % 3 === 0 && i < amu.length - 2) || i === amu.length - 1) g += `<text x="${x + bw / 2}" y="${y0 + 30}" font-size="15" fill="${C.text2}" text-anchor="middle">${r[col.version]}</text>`;
  });
  const mark = (ver, label, dy) => {
    const i = amu.findIndex((r) => r[col.version] === ver), r = amu[i];
    const x = x0 + i * slot + 3 + bw / 2, y = Y(n(r)) - 12;
    return `<line x1="${x}" x2="${x}" y1="${y}" y2="${y - dy}" stroke="${C.text2}" stroke-width="1.5"/><text x="${x - 8}" y="${y - dy - 10}" font-size="17" fill="${C.text}" text-anchor="end">${esc(label)}</text>`;
  };
  g += mark("0.1.9", `0.1.9, Apr 2025: CIP-56 V1 (5 interfaces)`, 60);
  g += mark("0.1.21", `0.1.21, Jun 2026: V2 added beside V1 (12)`, 40);
  g += `<text x="${(x0 + x1) / 2}" y="${y0 + 58}" font-size="16" fill="${C.text2}" text-anchor="middle">splice-amulet version</text>`;
  writeFileSync(new URL("3-token-standard.svg", out), svg("The token standard was added to an existing coin",
    "Token standard (CIP-56) interfaces implemented by templates in splice-amulet, by version.", g));
}
console.log("charts written");
