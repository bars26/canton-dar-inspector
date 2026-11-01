// Decode every DAR given on the command line and print a summary.
import { readFileSync } from "node:fs";
import { createDecoder, decodeDar } from "../src/decoder.js";

const dec = createDecoder();

let failures = 0;
for (const f of process.argv.slice(2)) {
  const t0 = performance.now();
  const r = await decodeDar(dec, new Uint8Array(readFileSync(f)));
  const ms = (performance.now() - t0).toFixed(0);
  const main = r.dalfs[0];
  const bad = r.dalfs.filter((d) => !d.hashOk || d.error);
  failures += bad.length;
  const tpl = main.pkg?.modules.reduce((n, m) => n + m.templates.length, 0);
  const ifc = main.pkg?.modules.reduce((n, m) => n + m.interfaces.length, 0);
  console.log(
    `${f.split("/").pop()}  ${ms}ms  dalfs=${r.dalfs.length}  LF=${main.lfVersion}  ` +
      `pkg=${main.pkg?.name}@${main.pkg?.version}  id=${main.computedHash.slice(0, 12)}  ` +
      `templates=${tpl} interfaces=${ifc}  upgrades=${main.pkg?.upgradesPackageId?.slice(0, 12) ?? "-"}  ` +
      `badDalfs=${bad.length}`,
  );
  for (const b of bad) console.log("   !", b.path.split("/").pop(), b.hashOk ? "" : "HASH MISMATCH", b.error ?? "");
}
process.exit(failures ? 1 : 0);
