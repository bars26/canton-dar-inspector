// Compare the main packages of two decoded DARs (output of decodeDar).
// Types are compared by their rendered form, which leaves out package IDs,
// so a type that only moved to a newer dependency version counts as unchanged.

const key = (module, name) => `${module}:${name}`;

function index(pkg, pick) {
  const m = new Map();
  for (const mod of pkg?.modules ?? []) for (const x of pick(mod)) m.set(key(mod.name, x.name), { ...x, module: mod.name });
  return m;
}

function diffNamed(a, b, same) {
  const added = [], removed = [], changed = [];
  for (const [k, x] of b) if (!a.has(k)) added.push(x);
  for (const [k, x] of a) {
    if (!b.has(k)) { removed.push(x); continue; }
    const d = same(x, b.get(k));
    if (d) changed.push(d);
  }
  return { added, removed, changed };
}

// Fields: report added / removed / retyped, plus whether B keeps A's order as a prefix.
function diffFields(fa, fb) {
  const A = new Map(fa.map((f) => [f.name, f.type]));
  const B = new Map(fb.map((f) => [f.name, f.type]));
  const added = fb.filter((f) => !A.has(f.name));
  const removed = fa.filter((f) => !B.has(f.name));
  const retyped = fa.filter((f) => B.has(f.name) && B.get(f.name) !== f.type).map((f) => ({ name: f.name, from: f.type, to: B.get(f.name) }));
  const prefixKept = fa.every((f, i) => fb[i]?.name === f.name);
  const empty = !added.length && !removed.length && !retyped.length && prefixKept;
  return empty ? null : { added, removed, retyped, prefixKept };
}

function diffChoices(ca, cb) {
  const A = new Map(ca.map((c) => [c.name, c]));
  const B = new Map(cb.map((c) => [c.name, c]));
  return diffNamed(A, B, (x, y) => {
    const changes = [];
    if (x.consuming !== y.consuming) changes.push({ what: "consuming", from: x.consuming ? "consuming" : "non-consuming", to: y.consuming ? "consuming" : "non-consuming" });
    if (x.argType !== y.argType) changes.push({ what: "argument", from: x.argType, to: y.argType });
    if (x.returnType !== y.returnType) changes.push({ what: "return type", from: x.returnType, to: y.returnType });
    return changes.length ? { name: x.name, changes } : null;
  });
}

const refName = (r) => `${r.module}:${r.name}`;
const emptyNamed = (d) => !d.added.length && !d.removed.length && !d.changed.length;

export function diffDars(ra, rb) {
  const A = ra.dalfs[0], B = rb.dalfs[0];
  const pa = A.pkg, pb = B.pkg;
  const dataA = index(pa, (m) => m.dataTypes);
  const dataB = index(pb, (m) => m.dataTypes);

  const templates = diffNamed(index(pa, (m) => m.templates), index(pb, (m) => m.templates), (x, y) => {
    // A template's fields are its record data type; compare via the template entry.
    const fields = diffFields(x.fields, y.fields);
    const choices = diffChoices(x.choices, y.choices);
    const ia = new Set(x.implements.map(refName)), ib = new Set(y.implements.map(refName));
    const implementsAdded = [...ib].filter((n) => !ia.has(n));
    const implementsRemoved = [...ia].filter((n) => !ib.has(n));
    const keyChanged = x.hasKey !== y.hasKey || x.keyType !== y.keyType ? { from: x.keyType, to: y.keyType } : null;
    if (!fields && emptyNamed(choices) && !implementsAdded.length && !implementsRemoved.length && !keyChanged) return null;
    return { name: x.name, module: x.module, fields, choices, implementsAdded, implementsRemoved, keyChanged };
  });

  const interfaces = diffNamed(index(pa, (m) => m.interfaces), index(pb, (m) => m.interfaces), (x, y) => {
    const choices = diffChoices(x.choices, y.choices);
    const methods = diffFields(x.methods, y.methods);
    const viewChanged = x.viewType !== y.viewType ? { from: x.viewType, to: y.viewType } : null;
    if (emptyNamed(choices) && !methods && !viewChanged) return null;
    return { name: x.name, module: x.module, choices, methods, viewChanged };
  });

  // Template records also appear as data types; leave them to the template diff.
  const tplKeys = new Set([...index(pa, (m) => m.templates).keys(), ...index(pb, (m) => m.templates).keys()]);
  for (const k of tplKeys) { dataA.delete(k); dataB.delete(k); }
  const dataTypes = diffNamed(dataA, dataB, (x, y) => {
    const kindChanged = x.kind !== y.kind ? { from: x.kind, to: y.kind } : null;
    const fields = x.kind === y.kind && x.kind !== "enum" ? diffFields(x.fields, y.fields) : null;
    const ca = new Set(x.constructors), cb = new Set(y.constructors);
    const ctorAdded = y.constructors.filter((c) => !ca.has(c));
    const ctorRemoved = x.constructors.filter((c) => !cb.has(c));
    const ctorPrefixKept = x.constructors.every((c, i) => y.constructors[i] === c);
    if (!kindChanged && !fields && !ctorAdded.length && !ctorRemoved.length && ctorPrefixKept) return null;
    return { name: x.name, module: x.module, kind: y.kind, isException: x.isException || y.isException, kindChanged, fields, ctorAdded, ctorRemoved, ctorPrefixKept };
  });

  const depName = (d) => d.pkg?.name ?? d.path.split("/").pop().replace(/-[0-9a-f]{64}\.dalf$/, "");
  const depMap = (r) => new Map(r.dalfs.slice(1).map((d) => [depName(d), d]));
  const da = depMap(ra), db = depMap(rb);
  const deps = { added: [], removed: [], changed: [] };
  for (const [n, d] of db) if (!da.has(n)) deps.added.push({ name: n, version: d.pkg?.version, id: d.computedHash });
  for (const [n, d] of da) {
    if (!db.has(n)) deps.removed.push({ name: n, version: d.pkg?.version, id: d.computedHash });
    else if (db.get(n).computedHash !== d.computedHash) deps.changed.push({ name: n, from: d.pkg?.version, to: db.get(n).pkg?.version, fromId: d.computedHash, toId: db.get(n).computedHash });
  }

  const result = {
    a: { name: pa?.name, version: pa?.version, id: A.computedHash, lf: A.lfVersion, sdk: ra.manifest["Sdk-Version"] },
    b: { name: pb?.name, version: pb?.version, id: B.computedHash, lf: B.lfVersion, sdk: rb.manifest["Sdk-Version"] },
    identical: A.computedHash === B.computedHash,
    templates, interfaces, dataTypes, deps,
  };
  result.upgradeRisks = upgradeRisks(result);
  return result;
}

// Changes that smart contract upgrades (SCU) normally reject. This is a
// heuristic summary; `dpm`/`damlc` upgrade checks on the real packages decide.
function upgradeRisks(d) {
  const r = [];
  const isOptional = (t) => /^Optional\b/.test(t);
  if (d.a.name && d.b.name && d.a.name !== d.b.name) r.push(`Package name changed (${d.a.name} → ${d.b.name}), so B is not an upgrade of A.`);
  for (const t of d.templates.removed) r.push(`Template ${key(t.module, t.name)} was removed.`);
  for (const i of d.interfaces.removed) r.push(`Interface ${key(i.module, i.name)} was removed.`);
  for (const t of d.templates.changed) {
    const k = key(t.module, t.name);
    for (const c of t.choices.removed) r.push(`Choice ${c.name} was removed from ${k}.`);
    for (const c of t.choices.changed) for (const x of c.changes) if (x.what === "consuming") r.push(`Choice ${c.name} on ${k} changed from ${x.from} to ${x.to}.`);
    if (t.keyChanged) r.push(`Contract key of ${k} changed.`);
    for (const x of t.implementsRemoved) r.push(`${k} no longer implements ${x}.`);
    fieldRisks(r, `template ${k}`, t.fields, isOptional);
  }
  // Exception payloads are never stored in contracts or choice arguments, so
  // removing or changing them cannot break existing ledger data.
  for (const dt of d.dataTypes.removed) if (!dt.isException) r.push(`Data type ${key(dt.module, dt.name)} was removed.`);
  for (const dt of d.dataTypes.changed) {
    if (dt.isException) continue;
    const k = key(dt.module, dt.name);
    if (dt.kindChanged) r.push(`Data type ${k} changed from ${dt.kindChanged.from} to ${dt.kindChanged.to}.`);
    if (dt.kind === "record") fieldRisks(r, `record ${k}`, dt.fields, isOptional);
    if (dt.kind === "variant" && dt.fields) {
      for (const f of dt.fields.removed) r.push(`Constructor ${f.name} was removed from variant ${k}.`);
      for (const f of dt.fields.retyped) r.push(`Constructor ${f.name} of variant ${k} changed type.`);
      if (!dt.fields.prefixKept && !dt.fields.removed.length) r.push(`Constructors of variant ${k} were reordered or inserted before existing ones.`);
    }
    for (const c of dt.ctorRemoved) r.push(`Enum value ${c} was removed from ${k}.`);
    if (!dt.ctorPrefixKept && !dt.ctorRemoved.length) r.push(`Enum values of ${k} were reordered or inserted before existing ones.`);
  }
  return r;
}

function fieldRisks(r, where, f, isOptional) {
  if (!f) return;
  for (const x of f.removed) r.push(`Field ${x.name} was removed from ${where}.`);
  for (const x of f.retyped) r.push(`Field ${x.name} in ${where} changed type (${x.from} → ${x.to}).`);
  for (const x of f.added) if (!isOptional(x.type)) r.push(`New field ${x.name} in ${where} is not Optional (${x.type}).`);
  if (!f.prefixKept && !f.removed.length) r.push(`Fields of ${where} were reordered or a new field was not added at the end.`);
}
