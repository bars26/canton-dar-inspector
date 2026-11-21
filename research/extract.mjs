// Builds the dataset behind "How Canton Coin's smart contracts changed".
//
// Usage: node research/extract.mjs <dir-with-splice-dars> <dar-dates.txt>
//   <dar-dates.txt> lines look like "2025-07-01 daml/dars/splice-amulet-0.1.10.dar"
//   (made with research/dar-dates.sh). The earliest date per file is used.
//
// Writes research/data/versions.csv, research/data/changes.csv and research/data/summary.json.
import { readFileSync, readdirSync, writeFileSync, mkdirSync } from "node:fs";
import { createDecoder, decodeDar } from "../src/decoder.js";
import { diffDars } from "../src/diff.js";

const [dir, datesFile] = process.argv.slice(2);
if (!dir || !datesFile) { console.error("usage: node research/extract.mjs <dar-dir> <dar-dates.txt>"); process.exit(1); }

const known = JSON.parse(readFileSync(new URL("../src/known-packages.json", import.meta.url)));
const firstSeen = {};
for (const l of readFileSync(datesFile, "utf8").split("\n")) {
  const m = l.match(/^(\d{4}-\d{2}-\d{2}) .*\/([^/]+\.dar)$/);
  if (m && (!firstSeen[m[2]] || m[1] < firstSeen[m[2]])) firstSeen[m[2]] = m[1];
}

const dec = createDecoder();
const fam = {};
for (const f of readdirSync(dir).filter((x) => x.endsWith(".dar"))) {
  const m = f.match(/^(.*)-(\d+)\.(\d+)\.(\d+)\.dar$/);
  if (m) (fam[m[1]] ??= []).push({ f, v: [+m[2], +m[3], +m[4]] });
}

const csv = (rows) => rows.map((r) => r.map((x) => {
  const s = String(x ?? "");
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}).join(",")).join("\n") + "\n";

const versions = [["package", "version", "first_in_repo", "package_id", "lf", "sdk", "modules", "templates", "choices",
  "interfaces", "serializable_types", "deps", "token_standard_interfaces_implemented"]];
const changes = [["package", "from", "to", "to_first_in_repo", "kind", "module", "entity", "detail"]];
const summary = {};

for (const [name, list] of Object.entries(fam).sort()) {
  list.sort((x, y) => x.v[0] - y.v[0] || x.v[1] - y.v[1] || x.v[2] - y.v[2]);
  let prev = null;
  const s = summary[name] = { versions: list.length, first: null, last: null, pairs: 0, risks: 0, templatesAdded: 0,
    templatesRemoved: 0, choicesAdded: 0, fieldsAdded: 0, optionalFieldsAdded: 0, interfacesAdded: 0, depChanges: 0, depOnlyPairs: 0, lf: {} };
  for (const { f } of list) {
    const bytes = new Uint8Array(readFileSync(`${dir}/${f}`));
    const r = await decodeDar(dec, bytes);
    const main = r.dalfs[0], pkg = main.pkg;
    if (main.error || !pkg) { console.warn(`skip ${f}: ${main.error ?? "no LF2 package"}`); continue; }
    const tpls = pkg.modules.flatMap((m) => m.templates);
    const impl = new Set();
    for (const t of tpls) for (const i of t.implements) if (i.module.startsWith("Splice.Api.Token.")) {
      impl.add(`${i.module.replace("Splice.Api.Token.", "")}.${i.name}`);
    }
    const date = firstSeen[f] ?? "";
    versions.push([name, pkg.version, date, main.computedHash, main.lfVersion, r.manifest["Sdk-Version"], pkg.modules.length,
      tpls.length, tpls.reduce((n, t) => n + t.choices.length, 0), pkg.modules.reduce((n, m) => n + m.interfaces.length, 0),
      pkg.modules.reduce((n, m) => n + m.dataTypes.length, 0), r.dalfs.length - 1, [...impl].sort().join(" ")]);
    s.first ??= { version: pkg.version, date };
    s.last = { version: pkg.version, date };
    s.lf[main.lfVersion] = (s.lf[main.lfVersion] ?? 0) + 1;

    if (prev) {
      const d = diffDars(prev.r, r);
      s.pairs++; s.risks += d.upgradeRisks.length;
      const add = (kind, module, entity, detail = "") => changes.push([name, prev.version, pkg.version, date, kind, module, entity, detail]);
      for (const t of d.templates.added) { s.templatesAdded++; add("template added", t.module, t.name, `${t.choices.length} choices`); }
      for (const t of d.templates.removed) { s.templatesRemoved++; add("template removed", t.module, t.name); }
      for (const t of d.templates.changed) {
        for (const c of t.choices.added) { s.choicesAdded++; add("choice added", t.module, `${t.name}.${c.name}`, c.consuming ? "consuming" : "non-consuming"); }
        for (const c of t.choices.removed) add("choice removed", t.module, `${t.name}.${c.name}`);
        for (const f of t.fields?.added ?? []) {
          s.fieldsAdded++; if (/^Optional\b/.test(f.type)) s.optionalFieldsAdded++;
          add("template field added", t.module, `${t.name}.${f.name}`, f.type);
        }
        for (const x of t.implementsAdded) add("implements added", t.module, t.name, x);
      }
      for (const i of d.interfaces.added) { s.interfacesAdded++; add("interface added", i.module, i.name); }
      for (const dt of d.dataTypes.added) add("data type added", dt.module, dt.name, dt.kind);
      for (const dt of d.dataTypes.changed) {
        for (const f of dt.fields?.added ?? []) {
          // Variant constructors are listed as fields; only record fields count as fields here.
          if (dt.kind === "record") { s.fieldsAdded++; if (/^Optional\b/.test(f.type)) s.optionalFieldsAdded++; }
          add(dt.kind === "variant" ? "variant constructor added" : "record field added", dt.module, `${dt.name}.${f.name}`, f.type);
        }
        for (const c of dt.ctorAdded) add("enum value added", dt.module, `${dt.name}.${c}`);
      }
      for (const x of d.deps.changed) { s.depChanges++; add("dependency changed", "", x.name, `${x.from} -> ${x.to}`); }
      for (const x of d.deps.added) { s.depChanges++; add("dependency added", "", x.name, x.version); }
      for (const r2 of d.upgradeRisks) add("upgrade risk", "", "", r2);
      const own = [d.templates, d.interfaces, d.dataTypes].some((x) => x.added.length || x.removed.length || x.changed.length);
      if (!own) s.depOnlyPairs++;
    }
    prev = { r, version: pkg.version };
  }
}

const out = new URL("./data/", import.meta.url);
mkdirSync(out, { recursive: true });
writeFileSync(new URL("versions.csv", out), csv(versions));
writeFileSync(new URL("changes.csv", out), csv(changes));
writeFileSync(new URL("summary.json", out), JSON.stringify(summary, null, 1) + "\n");
const tot = Object.values(summary).reduce((a, s) => ({ pairs: a.pairs + s.pairs, risks: a.risks + s.risks }), { pairs: 0, risks: 0 });
console.log(`${versions.length - 1} package versions, ${changes.length - 1} change rows, ${tot.pairs} upgrade pairs, ${tot.risks} risk flags.`);
// Known IDs are a sanity check: every main package should be an official one.
const unknown = versions.slice(1).filter((v) => !known[v[3]]);
console.log(`main package IDs not in known list: ${unknown.length}`);
