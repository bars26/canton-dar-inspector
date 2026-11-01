// DAR / Daml-LF decoder. Runs in the browser and in Node (>= 20).
// A .dar is a zip of .dalf files. Each .dalf is a protobuf `Archive` whose
// `payload` bytes are an `ArchivePayload`; the package ID is the SHA-256 of
// those payload bytes.
// Decoders are generated ahead of time from the official schema
// (scripts/gen-proto.mjs), so no code is generated at runtime.
import { daml_lf, daml_lf_2 } from "./gen/lf.js";
import { unzipSync, strFromU8 } from "fflate";

export function createDecoder() {
  const builtinName = Object.fromEntries(Object.entries(daml_lf_2.BuiltinType).map(([k, v]) => [v, k]));
  return { Archive: daml_lf.Archive, ArchivePayload: daml_lf.ArchivePayload, Package: daml_lf_2.Package, builtinName };
}

async function sha256Hex(bytes) {
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// MANIFEST.MF uses 72-col line folding: continuation lines start with a space.
export function parseManifest(text) {
  const out = {};
  const lines = text.replace(/\r/g, "").split("\n");
  let key = null;
  for (const line of lines) {
    if (line.startsWith(" ") && key) out[key] += line.slice(1);
    else if (line.includes(":")) {
      const i = line.indexOf(":");
      key = line.slice(0, i).trim();
      out[key] = line.slice(i + 1).trim();
    }
  }
  if (out.Dalfs) out.Dalfs = out.Dalfs.split(",").map((s) => s.trim()).filter(Boolean);
  return out;
}

const HEX64 = /([0-9a-f]{64})\.dalf$/;

export async function decodeDalf(dec, bytes, path) {
  const archive = dec.Archive.decode(bytes);
  const payloadBytes = archive.payload;
  const computed = await sha256Hex(payloadBytes);
  const nameHash = path.match(HEX64)?.[1] ?? null;
  const payload = dec.ArchivePayload.decode(payloadBytes);
  const result = {
    path,
    size: bytes.length,
    declaredHash: archive.hash,
    computedHash: computed,
    fileNameHash: nameHash,
    hashOk: archive.hash === computed && (!nameHash || nameHash === computed),
    lfVersion: payload.daml_lf_2 ? `2.${payload.minor}` : payload.daml_lf_1 ? `1.${payload.minor}` : "unknown",
    pkg: null,
    error: null,
  };
  if (payload.daml_lf_2) {
    try {
      result.pkg = summarizePackage(dec, dec.Package.decode(payload.daml_lf_2));
    } catch (e) {
      result.error = `LF2 decode failed: ${e.message}`;
    }
  } else if (payload.daml_lf_1) {
    result.error = "Daml-LF 1.x package: hash verified, contents not decoded (LF1 is not supported yet).";
  }
  return result;
}

function summarizePackage(dec, pkg) {
  const S = pkg.interned_strings;
  const dname = (i) => pkg.interned_dotted_names[i].segments_interned_str.map((s) => S[s]).join(".");
  const imports = pkg.package_imports?.imported_packages ?? [];
  const types = pkg.interned_types;

  // protobufjs returns proto3 defaults (0) for unset scalars, so oneofs must
  // be read through their `Sum` discriminator, never by null-checking a field.
  const pkgRef = (pid) => {
    switch (pid?.Sum) {
      case "imported_package_id_interned_str": return S[pid.imported_package_id_interned_str];
      case "package_import_id": return imports[pid.package_import_id];
      default: return null; // self
    }
  };
  const tyconRef = (tc) => ({
    pkg: pkgRef(tc.module?.package_id),
    module: dname(tc.module.module_name_interned_dname),
    name: dname(tc.name_interned_dname),
  });

  const renderType = (t, depth = 0) => {
    if (!t || depth > 40) return "?";
    const args = (a) => (a?.length ? " " + a.map((x) => wrap(renderType(x, depth + 1))).join(" ") : "");
    switch (t.Sum) {
      case "interned_type": return renderType(types[t.interned_type], depth + 1);
      case "var": return S[t.var.var_interned_str] + args(t.var.args);
      case "con": return tyconRef(t.con.tycon).name + args(t.con.args);
      case "syn": return dname(t.syn.tysyn.name_interned_dname) + args(t.syn.args);
      case "builtin": {
        const b = dec.builtinName[t.builtin.builtin] ?? "?";
        const a = t.builtin.args ?? [];
        if (b === "ARROW" && a.length === 2) return `${wrap(renderType(a[0], depth + 1))} -> ${renderType(a[1], depth + 1)}`;
        if (b === "LIST" && a.length === 1) return `[${renderType(a[0], depth + 1)}]`;
        return BUILTIN_LABEL[b] + args(a);
      }
      case "tapp": {
        // Newer LF versions encode `List Party` as TApp(List, Party) instead of
        // Builtin(List, [Party]). Unfold the application spine and render it like
        // the older form, so the same type always prints the same way.
        const spine = [];
        let head = t;
        for (let i = 0; i < 64; i++) {
          if (head?.Sum === "interned_type") head = types[head.interned_type];
          else if (head?.Sum === "tapp") { spine.unshift(head.tapp.rhs); head = head.tapp.lhs; }
          else break;
        }
        const s = head?.Sum;
        if (s === "builtin" || s === "con" || s === "var" || s === "syn") {
          const inner = head[s];
          return renderType({ Sum: s, [s]: { ...inner, args: [...(inner.args ?? []), ...spine] } }, depth + 1);
        }
        return `${renderType(head, depth + 1)}${spine.map((x) => " " + wrap(renderType(x, depth + 1))).join("")}`;
      }
      case "forall": return `forall ${t.forall.vars.map((v) => S[v.var_interned_str]).join(" ")}. ${renderType(t.forall.body, depth + 1)}`;
      case "struct": return `<${t.struct.fields.map((f) => `${S[f.field_interned_str]}: ${renderType(f.type, depth + 1)}`).join(", ")}>`;
      case "nat": return String(t.nat);
      default: return "?";
    }
  };
  const fields = (fs) => (fs ?? []).map((f) => ({ name: S[f.field_interned_str], type: renderType(f.type) }));

  const choice = (c) => ({
    name: S[c.name_interned_str],
    consuming: !!c.consuming,
    argType: renderType(c.arg_binder?.type),
    returnType: renderType(c.ret_type),
  });

  const modules = pkg.modules.map((m) => {
    const dataTypes = new Map(m.data_types.map((d) => [dname(d.name_interned_dname), d]));
    const exceptionNames = new Set(m.exceptions.map((e) => dname(e.name_interned_dname)));
    const recordFields = (name) => {
      const d = dataTypes.get(name);
      return d?.record ? fields(d.record.fields) : [];
    };
    return {
      name: dname(m.name_interned_dname),
      templates: m.templates.map((t) => {
        const name = dname(t.tycon_interned_dname);
        return {
          name,
          fields: recordFields(name),
          hasKey: !!t.key,
          keyType: t.key ? renderType(t.key.type) : null,
          choices: t.choices.map(choice),
          implements: t.implements.map((i) => tyconRef(i.interface)),
        };
      }),
      interfaces: m.interfaces.map((i) => ({
        name: dname(i.tycon_interned_dname),
        viewType: renderType(i.view),
        methods: i.methods.map((x) => ({ name: S[x.method_interned_name], type: renderType(x.type) })),
        choices: i.choices.map(choice),
        requires: i.requires.map(tyconRef),
      })),
      dataTypes: m.data_types
        .filter((d) => d.serializable && !d.interface)
        .map((d) => ({
          name: dname(d.name_interned_dname),
          isException: exceptionNames.has(dname(d.name_interned_dname)),
          params: d.params.map((p) => S[p.var_interned_str]),
          kind: d.record ? "record" : d.variant ? "variant" : d.enum ? "enum" : "other",
          fields: d.record ? fields(d.record.fields) : d.variant ? fields(d.variant.fields) : [],
          constructors: d.enum ? d.enum.constructors_interned_str.map((i) => S[i]) : [],
        })),
      exceptions: m.exceptions.map((e) => dname(e.name_interned_dname)),
      valueCount: m.values.length,
    };
  });

  const md = pkg.metadata;
  return {
    name: md ? S[md.name_interned_str] : null,
    version: md ? S[md.version_interned_str] : null,
    upgradesPackageId: md?.upgraded_package_id ? S[md.upgraded_package_id.upgraded_package_id_interned_str] : null,
    imports,
    modules,
  };
}

const BUILTIN_LABEL = {
  UNIT: "()", BOOL: "Bool", INT64: "Int", DATE: "Date", TIMESTAMP: "Time", NUMERIC: "Numeric",
  PARTY: "Party", TEXT: "Text", CONTRACT_ID: "ContractId", OPTIONAL: "Optional", LIST: "List",
  GENMAP: "Map", ANY: "Any", ANY_EXCEPTION: "AnyException", TYPE_REP: "TypeRep", ARROW: "->",
  UPDATE: "Update", FAILURE_CATEGORY: "FailureCategory", TEXTMAP: "TextMap",
  BIGNUMERIC: "BigNumeric", ROUNDING_MODE: "RoundingMode",
};

function wrap(s) {
  return /\s/.test(s) && !/^[[<(]/.test(s) ? `(${s})` : s;
}

// Decode a whole .dar (Uint8Array). Returns manifest + every dalf, main first.
export async function decodeDar(dec, darBytes) {
  const files = unzipSync(darBytes);
  const manifestBytes = files["META-INF/MANIFEST.MF"];
  const manifest = manifestBytes ? parseManifest(strFromU8(manifestBytes)) : {};
  const dalfPaths = Object.keys(files).filter((p) => p.endsWith(".dalf"));
  const dalfs = [];
  for (const p of dalfPaths) dalfs.push(await decodeDalf(dec, files[p], p));
  const main = manifest["Main-Dalf"];
  dalfs.sort((a, b) => (a.path === main ? -1 : b.path === main ? 1 : a.path.localeCompare(b.path)));
  const manifestListed = new Set(manifest.Dalfs ?? []);
  return {
    manifest,
    mainPath: main ?? null,
    dalfs,
    unlistedDalfs: manifest.Dalfs ? dalfPaths.filter((p) => !manifestListed.has(p)) : [],
    missingDalfs: (manifest.Dalfs ?? []).filter((p) => !files[p]),
  };
}
