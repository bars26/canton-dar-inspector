// Build src/known-packages.json: package IDs of official Splice DARs and every
// dependency they bundle (daml-prim, daml-stdlib, token-standard APIs, ...).
// Source: DARs committed in github.com/canton-network/splice (daml/dars).
import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import { createDecoder, decodeDar } from "../src/decoder.js";
const dec = createDecoder();
const known = {};
const src = process.argv[2];
for (const f of readdirSync(src).filter((x) => x.endsWith(".dar"))) {
  const r = await decodeDar(dec, new Uint8Array(readFileSync(`${src}/${f}`)));
  for (const d of r.dalfs) {
    if (!d.hashOk) throw new Error(`hash mismatch in ${f}: ${d.path}`);
    const label = d.pkg?.name ? `${d.pkg.name}@${d.pkg.version}` : d.path.split("/").pop().replace(/-[0-9a-f]{64}\.dalf$/, "");
    known[d.computedHash] = label;
  }
}
const sorted = Object.fromEntries(Object.entries(known).sort((a, b) => a[1].localeCompare(b[1])));
writeFileSync(new URL("../src/known-packages.json", import.meta.url), JSON.stringify(sorted, null, 0) + "\n");
console.log(Object.keys(sorted).length, "known package IDs");
