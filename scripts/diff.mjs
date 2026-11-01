// Usage: node scripts/diff.mjs old.dar new.dar  → prints a diff summary.
// Or:    node scripts/diff.mjs --all <dir>      → diffs every consecutive version pair.
import { readFileSync, readdirSync } from "node:fs";
import { createDecoder, decodeDar } from "../src/decoder.js";
import { diffDars } from "../src/diff.js";

const dec = createDecoder();
const load = async (f) => decodeDar(dec, new Uint8Array(readFileSync(f)));
const n = (d) => d.added.length + d.removed.length + d.changed.length;

function line(f1, f2, d) {
  return `${f1} → ${f2}: tpl +${d.templates.added.length}/-${d.templates.removed.length}/~${d.templates.changed.length}  ` +
    `ifc ${n(d.interfaces)}  types ${n(d.dataTypes)}  deps ${n(d.deps)}  risks=${d.upgradeRisks.length}`;
}

if (process.argv[2] === "--all") {
  const src = process.argv[3];
  const fam = {};
  for (const f of readdirSync(src).filter((x) => x.endsWith(".dar"))) {
    const m = f.match(/^(.*)-(\d+)\.(\d+)\.(\d+)\.dar$/);
    if (m) (fam[m[1]] ??= []).push({ f, v: [+m[2], +m[3], +m[4]] });
  }
  let pairs = 0, withRisk = 0;
  for (const list of Object.values(fam)) {
    list.sort((x, y) => x.v[0] - y.v[0] || x.v[1] - y.v[1] || x.v[2] - y.v[2]);
    for (let i = 1; i < list.length; i++) {
      const d = diffDars(await load(`${src}/${list[i - 1].f}`), await load(`${src}/${list[i].f}`));
      pairs++;
      if (d.upgradeRisks.length) { withRisk++; console.log(line(list[i - 1].f, list[i].f, d)); for (const r of d.upgradeRisks) console.log("    -", r); }
    }
  }
  console.log(`\n${pairs} consecutive pairs compared, ${withRisk} with upgrade risks.`);
} else {
  const [a, b] = process.argv.slice(2);
  const d = diffDars(await load(a), await load(b));
  console.log(line(a.split("/").pop(), b.split("/").pop(), d));
  console.log(JSON.stringify(d, null, 1).slice(0, 4000));
}
