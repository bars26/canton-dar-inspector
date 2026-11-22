import "./style.css";
import known from "./known-packages.json";
import { createDecoder, decodeDar, decodeDalf } from "./decoder.js";
import { diffDars } from "./diff.js";

const knownCount = document.getElementById("known-count");
if (knownCount) knownCount.textContent = String(Object.keys(known).length);

const dec = createDecoder();
const $ = (s) => document.querySelector(s);
const out = $("#out");
const status = $("#status");
const MAX_BYTES = 64 * 1024 * 1024;

// ---------- theme ----------
$("#theme").addEventListener("click", () => {
  const root = document.documentElement;
  const dark = root.dataset.theme ? root.dataset.theme === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
  root.dataset.theme = dark ? "light" : "dark";
  try { localStorage.setItem("theme", root.dataset.theme); } catch {}
});

// ---------- input ----------
const drop = $("#drop");
const fileInput = $("#file");
drop.addEventListener("click", (e) => { if (!e.target.closest("[data-sample]")) fileInput.click(); });
drop.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); fileInput.click(); } });
fileInput.addEventListener("change", () => fileInput.files[0] && loadFile(fileInput.files[0]));
for (const ev of ["dragenter", "dragover"]) drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add("over"); });
for (const ev of ["dragleave", "drop"]) drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove("over"); });
drop.addEventListener("drop", (e) => e.dataTransfer.files[0] && loadFile(e.dataTransfer.files[0]));
document.querySelectorAll("[data-sample]").forEach((b) =>
  b.addEventListener("click", async () => {
    const name = b.dataset.sample;
    setStatus(`Loading sample ${name}…`);
    try {
      const res = await fetch(`/samples/${name}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      await inspect(name, new Uint8Array(await res.arrayBuffer()));
    } catch (e) { fail(`Could not load the sample: ${e.message}`); }
  }),
);

async function loadFile(file) {
  if (file.size > MAX_BYTES) return fail(`That file is ${(file.size / 1048576).toFixed(1)} MB. The limit is 64 MB.`);
  setStatus(`Reading ${file.name}…`);
  await inspect(file.name, new Uint8Array(await file.arrayBuffer()));
}

// .dar files are zips (start with "PK"); anything else is tried as a single .dalf.
async function decodeBytes(name, bytes) {
  let result;
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) result = await decodeDar(dec, bytes);
  else {
    const d = await decodeDalf(dec, bytes, name);
    result = { manifest: {}, mainPath: name, dalfs: [d], unlistedDalfs: [], missingDalfs: [], single: true };
  }
  if (!result.dalfs.length) throw new Error("No .dalf files found. Is this a Daml archive?");
  return result;
}

async function inspect(name, bytes) {
  out.innerHTML = "";
  const t0 = performance.now();
  try {
    const result = await decodeBytes(name, bytes);
    setStatus(`Decoded ${name} in ${Math.round(performance.now() - t0)} ms.`);
    render(name, result);
  } catch (e) {
    fail(`Could not decode ${name}: ${e.message}. Expected a Daml .dar (zip) or .dalf (protobuf) file.`);
  }
}

function setStatus(msg) { status.className = "status"; status.textContent = msg; }
function fail(msg) { status.className = "status error"; status.textContent = msg; out.innerHTML = ""; }

// ---------- rendering ----------
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
// Small "?" link to the glossary at the bottom of the page; the title doubles as a hover tooltip.
const HELP = {
  id: "Fingerprint (SHA-256) of the package. Your node shows the same ID when you vet it.",
  integrity: "Every package in the file was re-fingerprinted in your browser and matched the ID written in the file.",
  official: "Official = matches a package published in the Canton Splice repository.",
  cip56: "The Canton Token Standard: shared interfaces that let any compatible wallet handle a token.",
  template: "Templates are contract types; choices are the actions people can take on them.",
  upgrade: "Flags changes that usually stop a package from being upgraded while contracts stay live.",
};
const help = (k) => `<a class="help" href="#g-${k === "template" ? "template" : k}" title="${esc(HELP[k])}" aria-label="What does this mean?">?</a>`;
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
const short = (id) => (id ? `${id.slice(0, 8)}…${id.slice(-4)}` : "—");
const idChip = (id) => `<code class="id" title="${esc(id)}">${esc(short(id))}</code><button class="copy" data-copy="${esc(id)}" aria-label="Copy package ID">⧉</button>`;

function labelFor(id, byId) {
  if (known[id]) return { text: known[id], known: true };
  const d = byId.get(id);
  if (d?.pkg?.name) return { text: `${d.pkg.name}@${d.pkg.version}`, known: false };
  return { text: null, known: false };
}

// Interfaces from the Splice / CIP-56 token standard live in Splice.Api.* modules.
function standardOf(ref) {
  return ref.module.startsWith("Splice.Api.") ? ref.module.replace(/^Splice\.Api\./, "") : null;
}

function render(fileName, r) {
  const main = r.dalfs[0];
  const pkg = main.pkg;
  const byId = new Map(r.dalfs.map((d) => [d.computedHash, d]));
  const verified = r.dalfs.filter((d) => d.hashOk).length;
  const allOk = verified === r.dalfs.length && !r.missingDalfs.length && !r.unlistedDalfs.length;
  const modules = pkg?.modules ?? [];
  const templates = modules.flatMap((m) => m.templates.map((t) => ({ ...t, module: m.name })));
  const interfaces = modules.flatMap((m) => m.interfaces.map((i) => ({ ...i, module: m.name })));
  const mainKnown = known[main.computedHash];

  const html = [];

  // Summary
  html.push(`
  <section class="card summary">
    <div class="sum-head">
      <div>
        <p class="eyebrow">${r.single ? "Daml-LF package" : "Main package"}</p>
        <h2>${esc(pkg?.name ?? fileName)} <span class="ver">${esc(pkg?.version ?? "")}</span></h2>
      </div>
      <span class="badge ${allOk ? "ok" : "bad"}" title="${esc(HELP.integrity)}">${allOk ? "✓ Integrity verified" : "✗ Integrity problem"}</span>
    </div>
    <dl class="facts">
      <div><dt>Package ID ${help("id")}</dt><dd>${idChip(main.computedHash)}</dd></div>
      <div><dt>Daml-LF</dt><dd>${esc(main.lfVersion)}</dd></div>
      ${r.manifest["Sdk-Version"] ? `<div><dt>SDK</dt><dd>${esc(r.manifest["Sdk-Version"])}</dd></div>` : ""}
      <div><dt>Contents</dt><dd>${plural(templates.length, "template")} · ${plural(interfaces.length, "interface")} · ${plural(modules.length, "module")}</dd></div>
      <div><dt>Packages in file</dt><dd>${r.dalfs.length}</dd></div>
      ${pkg?.upgradesPackageId ? `<div><dt>Upgrades</dt><dd>${idChip(pkg.upgradesPackageId)}</dd></div>` : ""}
    </dl>
    ${mainKnown ? `<p class="note ok-note">This package ID matches the official Splice release <b>${esc(mainKnown)}</b> from <a href="https://github.com/canton-network/splice/tree/main/daml/dars" target="_blank" rel="noopener">canton-network/splice</a>, so it is the unmodified file. ${help("official")}</p>` : ""}
    ${main.error ? `<p class="note warn-note">${esc(main.error)}</p>` : ""}
  </section>`);

  // Integrity
  const problems = [];
  for (const d of r.dalfs.filter((d) => !d.hashOk)) {
    const why = d.declaredHash !== d.computedHash ? "the hash stored in the archive does not match its contents" : "the file name does not match its contents";
    problems.push(`<li><b>${esc(d.path.split("/").pop())}</b>: ${why}. Computed <code>${esc(short(d.computedHash))}</code>.</li>`);
  }
  for (const p of r.missingDalfs) problems.push(`<li>Listed in MANIFEST.MF but missing from the archive: <code>${esc(p)}</code></li>`);
  for (const p of r.unlistedDalfs) problems.push(`<li>In the archive but not listed in MANIFEST.MF: <code>${esc(p)}</code></li>`);
  html.push(`
  <section class="card">
    <h3>Integrity ${help("integrity")}</h3>
    <p>${verified} of ${r.dalfs.length} package${r.dalfs.length === 1 ? "" : "s"} re-hashed in your browser (SHA-256 of the payload) and matched ${r.single ? "the hash stored in the archive" : "both the stored hash and the file name"}.</p>
    ${problems.length ? `<ul class="problems">${problems.join("")}</ul>` : ""}
    <p class="muted small">The package ID a participant shows when you vet or upload this file is the same SHA-256. Compare it with the ID you expect before you vet.</p>
  </section>`);

  // Token standard
  const usages = templates.flatMap((t) =>
    t.implements.map((ref) => ({ t, ref, std: standardOf(ref) })).filter((u) => u.std),
  );
  const ownApi = interfaces.filter((i) => i.module.startsWith("Splice.Api."));
  if (usages.length || ownApi.length) {
    const rows = usages.map(({ t, ref, std }) => {
      const lab = ref.pkg ? labelFor(ref.pkg, byId) : { text: "this package", known: !!mainKnown };
      const src = lab.known
        ? `<span class="badge ok sm" title="${esc(HELP.official)}">official</span> ${esc(lab.text)}`
        : `<span class="badge bad sm" title="Not one of the official Splice API packages. Check this ID before relying on it.">unrecognised</span> ${esc(lab.text ?? "unknown package")} ${ref.pkg ? idChip(ref.pkg) : ""}`;
      return `<tr><td><b>${esc(t.name)}</b><br><code class="muted mod">${esc(t.module)}</code></td><td>${esc(std)}.${esc(ref.name)}</td><td class="pkgcol">${src}</td></tr>`;
    });
    html.push(`
    <section class="card">
      <h3>Token Standard (CIP-56) usage ${help("cip56")}</h3>
      ${usages.length ? `
      <p>These templates implement Splice token-standard interfaces. Wallets and explorers treat them as tokens through these interfaces.</p>
      <div class="scroll"><table><thead><tr><th>Template</th><th>Implements</th><th>Interface package</th></tr></thead><tbody>${rows.join("")}</tbody></table></div>
      ${usages.some((u) => u.ref.pkg && !labelFor(u.ref.pkg, byId).known) ? `<p class="note warn-note">At least one interface comes from a package ID that is not in the official Splice list bundled with this tool. That can be a newer release, or a look-alike interface. Check the ID before you rely on it.</p>` : ""}` : ""}
      ${ownApi.length ? `<p>This package <b>defines</b> token-standard interfaces: ${ownApi.map((i) => `<code>${esc(i.module)}:${esc(i.name)}</code>`).join(", ")}.</p>` : ""}
    </section>`);
  }

  // Contents
  if (modules.length) {
    html.push(`
    <section class="card">
      <div class="contents-head">
        <h3>Contents ${help("template")}</h3>
        <input id="q" type="search" placeholder="Filter templates, choices, fields…" aria-label="Filter contents" />
      </div>
      <div id="mods">${modules.filter((m) => m.templates.length || m.interfaces.length || m.dataTypes.length).map((m) => renderModule(m, byId)).join("")}</div>
    </section>`);
  }

  // Dependencies
  if (r.dalfs.length > 1) {
    const rows = r.dalfs.slice(1).map((d) => {
      const lab = labelFor(d.computedHash, byId);
      const name = d.pkg?.name ? `${d.pkg.name} ${d.pkg.version}` : d.path.split("/").pop().replace(/-[0-9a-f]{64}\.dalf$/, "");
      return `<tr><td>${esc(name)}</td><td>${idChip(d.computedHash)}</td><td>${esc(d.lfVersion)}</td><td>${d.hashOk ? '<span class="badge ok sm">✓</span>' : '<span class="badge bad sm">✗</span>'}</td><td>${lab.known ? '<span class="badge ok sm">official</span>' : '<span class="muted">—</span>'}</td></tr>`;
    });
    html.push(`
    <section class="card">
      <details>
        <summary><h3>Bundled dependencies (${r.dalfs.length - 1})</h3></summary>
        <div class="scroll"><table><thead><tr><th>Package</th><th>ID</th><th>LF</th><th>Hash</th><th>Splice list</th></tr></thead><tbody>${rows.join("")}</tbody></table></div>
      </details>
    </section>`);
  }

  out.innerHTML = html.join("");
  wireUp();
  out.querySelector(".summary")?.scrollIntoView({ behavior: "smooth", block: "start" });
}

function renderChoices(choices) {
  if (!choices.length) return "";
  return `<ul class="choices">${choices
    .map((c) => `<li class="filterable"><span class="cname">${esc(c.name)}</span>
      <span class="badge sm ${c.consuming ? "warn" : "neutral"}" title="${c.consuming ? "Exercising archives the contract" : "Contract stays active"}">${c.consuming ? "consuming" : "non-consuming"}</span>
      <span class="sig"><code>${esc(c.argType)}</code> → <code>${esc(c.returnType)}</code></span></li>`)
    .join("")}</ul>`;
}

function renderFields(fields) {
  if (!fields.length) return `<p class="muted small">No fields.</p>`;
  return `<table class="fields"><tbody>${fields.map((f) => `<tr class="filterable"><td>${esc(f.name)}</td><td><code>${esc(f.type)}</code></td></tr>`).join("")}</tbody></table>`;
}

function renderModule(m, byId) {
  const tpl = m.templates.map((t) => `
    <div class="item filterable-group">
      <h4><span class="kind t">template</span> ${esc(t.name)}</h4>
      ${t.implements.length ? `<p class="small">Implements ${t.implements.map((i) => `<code title="${esc(i.pkg ?? "this package")}">${esc(i.module)}:${esc(i.name)}</code>`).join(", ")}</p>` : ""}
      ${t.hasKey ? `<p class="small">Contract key: <code>${esc(t.keyType)}</code></p>` : ""}
      <div class="cols"><div><h5>Fields</h5>${renderFields(t.fields)}</div><div><h5>Choices (${t.choices.length})</h5>${renderChoices(t.choices)}</div></div>
    </div>`);
  const ifc = m.interfaces.map((i) => `
    <div class="item filterable-group">
      <h4><span class="kind i">interface</span> ${esc(i.name)}</h4>
      <p class="small">View: <code>${esc(i.viewType)}</code>${i.requires.length ? ` · requires ${i.requires.map((r) => `<code>${esc(r.name)}</code>`).join(", ")}` : ""}</p>
      <div class="cols">
        <div><h5>Methods (${i.methods.length})</h5>${i.methods.length ? `<table class="fields"><tbody>${i.methods.map((x) => `<tr class="filterable"><td>${esc(x.name)}</td><td><code>${esc(x.type)}</code></td></tr>`).join("")}</tbody></table>` : `<p class="muted small">None.</p>`}</div>
        <div><h5>Choices (${i.choices.length})</h5>${renderChoices(i.choices)}</div>
      </div>
    </div>`);
  const types = m.dataTypes.length
    ? `<details class="types"><summary>Data types (${m.dataTypes.length})</summary>${m.dataTypes
        .map((d) => `<div class="dt filterable-group"><p><span class="kind d">${d.kind}</span> <b>${esc(d.name)}</b>${d.params.length ? ` <span class="muted">${esc(d.params.join(" "))}</span>` : ""}</p>
          ${d.kind === "enum" ? `<p class="small"><code>${esc(d.constructors.join(" | "))}</code></p>` : renderFields(d.fields)}</div>`)
        .join("")}</details>`
    : "";
  return `<details class="module" open><summary><code>${esc(m.name)}</code> <span class="muted small">${plural(m.templates.length, "template")} · ${plural(m.interfaces.length, "interface")}</span></summary>${tpl.join("")}${ifc.join("")}${types}</details>`;
}

function wireUp() {
  out.querySelectorAll("[data-copy]").forEach((b) =>
    b.addEventListener("click", async () => {
      try { await navigator.clipboard.writeText(b.dataset.copy); b.textContent = "✓"; setTimeout(() => (b.textContent = "⧉"), 1200); } catch {}
    }),
  );
  const q = $("#q");
  if (!q) return;
  q.addEventListener("input", () => {
    const term = q.value.trim().toLowerCase();
    out.querySelectorAll("#mods .filterable-group").forEach((g) => {
      g.hidden = !!term && !g.textContent.toLowerCase().includes(term);
    });
    out.querySelectorAll("#mods details").forEach((d) => {
      if (term) d.open = !!d.querySelector(".filterable-group:not([hidden])");
    });
  });
}

// ---------- compare mode ----------
const compareSection = $("#compare");
const slots = { a: null, b: null };

function setMode(mode) {
  document.querySelectorAll("[data-mode]").forEach((t) => t.setAttribute("aria-selected", String(t.dataset.mode === mode)));
  compareSection.hidden = mode !== "compare";
  drop.hidden = mode !== "inspect";
  out.innerHTML = "";
  setStatus("");
  if (mode === "compare" && slots.a && slots.b) runCompare();
  try { history.replaceState(null, "", mode === "compare" ? "#compare" : location.pathname); } catch {}
}
document.querySelectorAll("[data-mode]").forEach((t) => t.addEventListener("click", () => setMode(t.dataset.mode)));
if (location.hash === "#compare") setMode("compare");

document.querySelectorAll(".slot").forEach((el) => {
  const input = el.querySelector("input");
  const which = el.dataset.slot;
  el.addEventListener("click", () => input.click());
  el.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); input.click(); } });
  input.addEventListener("change", () => input.files[0] && loadSlot(which, input.files[0]));
  for (const ev of ["dragenter", "dragover"]) el.addEventListener(ev, (e) => { e.preventDefault(); el.classList.add("over"); });
  for (const ev of ["dragleave", "drop"]) el.addEventListener(ev, (e) => { e.preventDefault(); el.classList.remove("over"); });
  el.addEventListener("drop", (e) => e.dataTransfer.files[0] && loadSlot(which, e.dataTransfer.files[0]));
});

document.querySelectorAll("[data-pair]").forEach((b) =>
  b.addEventListener("click", async () => {
    const [na, nb] = b.dataset.pair.split(",");
    setStatus("Loading samples…");
    try {
      const get = async (n) => { const r = await fetch(`/samples/${n}`); if (!r.ok) throw new Error(`HTTP ${r.status}`); return new Uint8Array(await r.arrayBuffer()); };
      const [ba, bb] = await Promise.all([get(na), get(nb)]);
      await setSlot("a", na, ba);
      await setSlot("b", nb, bb);
    } catch (e) { fail(`Could not load the samples: ${e.message}`); }
  }),
);

async function loadSlot(which, file) {
  if (file.size > MAX_BYTES) return fail(`That file is ${(file.size / 1048576).toFixed(1)} MB. The limit is 64 MB.`);
  await setSlot(which, file.name, new Uint8Array(await file.arrayBuffer()));
}

async function setSlot(which, name, bytes) {
  const el = document.querySelector(`.slot[data-slot="${which}"]`);
  try {
    const result = await decodeBytes(name, bytes);
    slots[which] = { name, result };
    const p = result.dalfs[0].pkg;
    el.querySelector(".slot-name").innerHTML = `<b>${esc(p?.name ?? name)}</b> ${esc(p?.version ?? "")}<br><code class="muted small">${esc(short(result.dalfs[0].computedHash))}</code>`;
    el.classList.add("filled");
  } catch (e) {
    slots[which] = null;
    el.classList.remove("filled");
    el.querySelector(".slot-name").innerHTML = `<span class="err">Could not decode ${esc(name)}</span>`;
    return fail(`Could not decode ${name}: ${e.message}`);
  }
  if (slots.a && slots.b) runCompare();
  else setStatus(`Loaded ${name}. Now add the ${which === "a" ? "new (B)" : "old (A)"} version.`);
}

function runCompare() {
  const t0 = performance.now();
  const d = diffDars(slots.a.result, slots.b.result);
  setStatus(`Compared in ${Math.round(performance.now() - t0)} ms.`);
  out.innerHTML = renderDiff(d, slots.a.result, slots.b.result);
  wireUp();
}

const sign = (s, cls) => `<span class="sg ${cls}">${s}</span>`;
const nameList = (xs) => xs.map((x) => `<code>${esc(x)}</code>`).join(", ");

function renderFieldDiff(f) {
  if (!f) return "";
  const rows = [
    ...f.added.map((x) => `<li>${sign("+", "add")} field <code>${esc(x.name)}</code> <span class="muted">: ${esc(x.type)}</span></li>`),
    ...f.removed.map((x) => `<li>${sign("−", "del")} field <code>${esc(x.name)}</code> <span class="muted">: ${esc(x.type)}</span></li>`),
    ...f.retyped.map((x) => `<li>${sign("~", "chg")} field <code>${esc(x.name)}</code>: <code>${esc(x.from)}</code> → <code>${esc(x.to)}</code></li>`),
  ];
  if (!f.prefixKept && !f.removed.length) rows.push(`<li>${sign("~", "chg")} field order changed</li>`);
  return rows.join("");
}

function renderChoiceDiff(c) {
  return [
    ...c.added.map((x) => `<li>${sign("+", "add")} choice <code>${esc(x.name)}</code> <span class="muted">${x.consuming ? "consuming" : "non-consuming"} · ${esc(x.argType)} → ${esc(x.returnType)}</span></li>`),
    ...c.removed.map((x) => `<li>${sign("−", "del")} choice <code>${esc(x.name)}</code></li>`),
    ...c.changed.map((x) => `<li>${sign("~", "chg")} choice <code>${esc(x.name)}</code>: ${x.changes.map((y) => `${esc(y.what)} <code>${esc(y.from)}</code> → <code>${esc(y.to)}</code>`).join("; ")}</li>`),
  ].join("");
}

function renderNamedSection(title, d, renderChanged, renderAdded) {
  const total = d.added.length + d.removed.length + d.changed.length;
  if (!total) return "";
  const items = [
    ...d.added.map((x) => `<div class="ditem add"><p>${sign("+", "add")} <b>${esc(x.name)}</b> <code class="muted mod">${esc(x.module)}</code></p>${renderAdded ? renderAdded(x) : ""}</div>`),
    ...d.removed.map((x) => `<div class="ditem del"><p>${sign("−", "del")} <b>${esc(x.name)}</b> <code class="muted mod">${esc(x.module)}</code></p></div>`),
    ...d.changed.map((x) => `<div class="ditem chg"><p>${sign("~", "chg")} <b>${esc(x.name)}</b> <code class="muted mod">${esc(x.module)}</code></p><ul class="dl">${renderChanged(x)}</ul></div>`),
  ];
  return `<section class="card"><details ${total <= 30 ? "open" : ""}><summary><h3>${title}</h3> <span class="counts">${d.added.length ? sign(`+${d.added.length}`, "add") : ""} ${d.removed.length ? sign(`−${d.removed.length}`, "del") : ""} ${d.changed.length ? sign(`~${d.changed.length}`, "chg") : ""}</span></summary>${items.join("")}</details></section>`;
}

function renderDiff(d, ra, rb) {
  const A = d.a, B = d.b;
  const ka = known[A.id], kb = known[B.id];
  const html = [];
  const meta = (x, k) => `<div><p class="eyebrow">${x === A ? "A · old" : "B · new"}</p><h2>${esc(x.name)} <span class="ver">${esc(x.version)}</span></h2>
    <p class="small">${idChip(x.id)} · LF ${esc(x.lf)}${x.sdk ? ` · SDK ${esc(x.sdk)}` : ""}</p>
    ${k ? `<span class="badge ok sm">official ${esc(k)}</span>` : `<span class="badge neutral sm">not in Splice list</span>`}</div>`;
  html.push(`<section class="card"><div class="pair">${meta(A, ka)}<div class="arrow" aria-hidden="true">→</div>${meta(B, kb)}</div>
    ${d.identical ? `<p class="note ok-note">Both files contain the same package (identical package ID). Nothing changed.</p>` : ""}</section>`);

  if (!d.identical) {
    const risks = d.upgradeRisks;
    html.push(`<section class="card">
      <h3>Upgrade check ${help("upgrade")}</h3>
      ${risks.length
        ? `<p><span class="badge bad">✗ ${plural(risks.length, "change")} that smart contract upgrades normally reject</span></p><ul class="problems">${risks.map((r) => `<li>${esc(r)}</li>`).join("")}</ul>`
        : `<p><span class="badge ok">✓ No upgrade-breaking changes found</span></p><p>Nothing was removed, no field or choice changed type, and new template and record fields are <code>Optional</code> and added at the end.</p>`}
      <p class="muted small">This is a structural check of the decoded packages. It does not look at choice bodies, signatories or ensure clauses. The upgrade check in <code>dpm</code>/<code>damlc</code> and the participant is what decides. Tested on all 212 consecutive Splice releases: none are flagged.</p>
    </section>`);

    html.push(renderNamedSection("Templates", d.templates, (t) => [
      renderFieldDiff(t.fields),
      renderChoiceDiff(t.choices),
      ...t.implementsAdded.map((x) => `<li>${sign("+", "add")} implements <code>${esc(x)}</code></li>`),
      ...t.implementsRemoved.map((x) => `<li>${sign("−", "del")} no longer implements <code>${esc(x)}</code></li>`),
      t.keyChanged ? `<li>${sign("~", "chg")} contract key <code>${esc(t.keyChanged.from ?? "none")}</code> → <code>${esc(t.keyChanged.to ?? "none")}</code></li>` : "",
    ].join(""), (t) => `<p class="small muted">${plural(t.fields.length, "field")} · ${plural(t.choices.length, "choice")}${t.choices.length ? `: ${nameList(t.choices.map((c) => c.name))}` : ""}</p>`));

    html.push(renderNamedSection("Interfaces", d.interfaces, (i) => [
      i.viewChanged ? `<li>${sign("~", "chg")} view <code>${esc(i.viewChanged.from)}</code> → <code>${esc(i.viewChanged.to)}</code></li>` : "",
      i.methods ? renderFieldDiff(i.methods).replaceAll("field", "method") : "",
      renderChoiceDiff(i.choices),
    ].join("")));

    html.push(renderNamedSection("Data types", d.dataTypes, (t) => [
      t.isException ? `<li class="muted">exception payload: not stored in contracts</li>` : "",
      t.kindChanged ? `<li>${sign("~", "chg")} kind ${esc(t.kindChanged.from)} → ${esc(t.kindChanged.to)}</li>` : "",
      t.kind === "variant" ? renderFieldDiff(t.fields).replaceAll("field", "constructor") : renderFieldDiff(t.fields),
      ...t.ctorAdded.map((c) => `<li>${sign("+", "add")} value <code>${esc(c)}</code></li>`),
      ...t.ctorRemoved.map((c) => `<li>${sign("−", "del")} value <code>${esc(c)}</code></li>`),
    ].join("")));

    const dp = d.deps;
    if (dp.added.length + dp.removed.length + dp.changed.length) {
      const rows = [
        ...dp.changed.map((x) => `<tr><td>${sign("~", "chg")} ${esc(x.name)}</td><td>${esc(x.from ?? "")} → ${esc(x.to ?? "")}</td><td>${idChip(x.toId)}</td></tr>`),
        ...dp.added.map((x) => `<tr><td>${sign("+", "add")} ${esc(x.name)}</td><td>${esc(x.version ?? "")}</td><td>${idChip(x.id)}</td></tr>`),
        ...dp.removed.map((x) => `<tr><td>${sign("−", "del")} ${esc(x.name)}</td><td>${esc(x.version ?? "")}</td><td>${idChip(x.id)}</td></tr>`),
      ];
      html.push(`<section class="card"><details><summary><h3>Dependencies</h3> <span class="counts">${dp.added.length ? sign(`+${dp.added.length}`, "add") : ""} ${dp.removed.length ? sign(`−${dp.removed.length}`, "del") : ""} ${dp.changed.length ? sign(`~${dp.changed.length}`, "chg") : ""}</span></summary>
        <div class="scroll"><table><thead><tr><th>Package</th><th>Version</th><th>ID (B)</th></tr></thead><tbody>${rows.join("")}</tbody></table></div></details></section>`);
    }

    const integrity = [ra, rb].map((r, i) => ({ side: i ? "B" : "A", bad: r.dalfs.filter((x) => !x.hashOk).length }));
    if (integrity.some((x) => x.bad)) html.push(`<section class="card"><p class="note warn-note">${integrity.filter((x) => x.bad).map((x) => `File ${x.side} has ${plural(x.bad, "package")} whose hash does not match its contents.`).join(" ")} Open it in Inspect mode for details.</p></section>`);
  }
  return html.join("");
}
