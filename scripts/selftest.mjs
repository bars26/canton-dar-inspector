// Quick regression check on the bundled samples: hashes verify, known IDs match,
// a real upgrade has no upgrade risks and the reverse direction does.
import { readFileSync } from "node:fs";
import { createDecoder, decodeDar } from "../src/decoder.js";
import { diffDars } from "../src/diff.js";
import known from "../src/known-packages.json" with { type: "json" };

const dec = createDecoder();
const load = (n) => decodeDar(dec, new Uint8Array(readFileSync(new URL(`../public/samples/${n}`, import.meta.url))));
let ok = true;
const check = (cond, msg) => { console.log(`${cond ? "ok  " : "FAIL"} ${msg}`); ok &&= cond; };

const names = ["splice-api-token-holding-v1-1.0.0.dar", "splice-test-token-v2-1.0.2.dar", "splice-amulet-0.1.5.dar", "splice-amulet-0.1.6.dar"];
const r = Object.fromEntries(await Promise.all(names.map(async (n) => [n, await load(n)])));
for (const n of names) {
  check(r[n].dalfs.every((d) => d.hashOk && !d.error), `${n}: all ${r[n].dalfs.length} packages decode and verify`);
  check(!!known[r[n].dalfs[0].computedHash], `${n}: main package is in the official Splice list`);
}
const fwd = diffDars(r["splice-amulet-0.1.5.dar"], r["splice-amulet-0.1.6.dar"]);
check(fwd.upgradeRisks.length === 0 && fwd.templates.added.length === 5, "amulet 0.1.5 → 0.1.6: 5 templates added, no upgrade risks");
const back = diffDars(r["splice-amulet-0.1.6.dar"], r["splice-amulet-0.1.5.dar"]);
check(back.upgradeRisks.length > 0, `amulet 0.1.6 → 0.1.5: downgrade flagged (${back.upgradeRisks.length} risks)`);
process.exit(ok ? 0 : 1);
