// Update src/known-packages.json: package IDs of official Splice DARs and every
// dependency they bundle (daml-prim, daml-stdlib, token-standard APIs, ...).
// Source: DARs committed in github.com/canton-network/splice (daml/dars).
//
// Usage: node scripts/known.mjs <dir-of-dars> [--fresh]
// By default new IDs are added to the existing list and nothing is removed, so a
// package stays "official" even after Splice deletes its old DAR file.
// --fresh rebuilds the list from <dir> only.
import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import { createDecoder, decodeDar } from "../src/decoder.js";

const src = process.argv[2];
if (!src) { console.error("usage: node scripts/known.mjs <dir-of-dars> [--fresh]"); process.exit(1); }
const out = new URL("../src/known-packages.json", import.meta.url);
const known = process.argv.includes("--fresh") ? {} : JSON.parse(readFileSync(out, "utf8"));
const before = Object.keys(known).length;

const dec = createDecoder();
for (const f of readdirSync(src).filter((x) => x.endsWith(".dar"))) {
  const r = await decodeDar(dec, new Uint8Array(readFileSync(`${src}/${f}`)));
  for (const d of r.dalfs) {
    if (!d.hashOk) throw new Error(`hash mismatch in ${f}: ${d.path}`);
    const label = d.pkg?.name ? `${d.pkg.name}@${d.pkg.version}` : d.path.split("/").pop().replace(/-[0-9a-f]{64}\.dalf$/, "");
    known[d.computedHash] = label;
  }
}
// Stable sort by label: existing entries keep their order, so an unchanged
// list produces an identical file.
const sorted = Object.fromEntries(Object.entries(known).sort((a, b) => a[1].localeCompare(b[1])));
writeFileSync(out, JSON.stringify(sorted, null, 0) + "\n");
const after = Object.keys(sorted).length;
console.log(`${after} known package IDs (+${after - before} new)`);
