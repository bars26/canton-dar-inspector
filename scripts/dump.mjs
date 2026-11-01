import { readFileSync } from "node:fs";
import { createDecoder, decodeDar } from "../src/decoder.js";
const dec = createDecoder();
const r = await decodeDar(dec, new Uint8Array(readFileSync(process.argv[2])));
const p = r.dalfs[0].pkg; const want = process.argv[3];
for (const m of p.modules) {
  if (want && !m.name.includes(want)) continue;
  for (const i of m.interfaces) console.log(JSON.stringify({ module: m.name, interface: i }, null, 1));
  for (const t of m.templates) console.log(JSON.stringify({ module: m.name, template: t }, null, 1));
}
console.log("imports:", p.imports.length, "sdk:", r.manifest["Sdk-Version"]);
