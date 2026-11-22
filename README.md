# Canton DAR Inspector

[![Listed on Canton Developer Hub](https://img.shields.io/badge/listed%20on-Canton%20Developer%20Hub-4F46E5)](https://dev-hub.canton.foundation)

Drop a Canton / Daml `.dar` (or `.dalf`) file and see what it contains before you vet or upload it. Everything runs in your browser; the file is never uploaded.

## What it shows

- **Package ID, re-computed.** The SHA-256 of each package payload is calculated in the browser and checked against the hash stored in the archive and the ID in the file name. This is the same ID a participant shows when you vet the package.
- **Official Splice match.** IDs are compared against packages from [canton-network/splice](https://github.com/canton-network/splice/tree/main/daml/dars), so you can see whether a file is an unmodified Splice release.
- **Token Standard (CIP-56) usage.** Which templates implement `Splice.Api.Token.*` interfaces, and whether those interfaces come from the official API packages or an unrecognised package ID.
- **Contents.** Modules, templates (fields, choices, consuming or not, argument and return types, implemented interfaces, keys), interfaces (view type, methods, choices) and serializable data types. Filterable.
- **Bundled dependencies** with their IDs and LF versions.
- **Compare two versions.** Drop an old and a new `.dar` to see templates, choices, fields, interfaces, data types and dependencies that were added, removed or changed. An upgrade check flags changes that Daml smart contract upgrades normally reject (removed templates, choices or fields, changed field types, new non-`Optional` fields, reordering). It is a structural check only; the `dpm`/`damlc` upgrade check is authoritative. Run against all 212 consecutive Splice releases (real upgrades), it flags none of them; reversed pairs such as amulet 0.1.25 → 0.1.24 are flagged.

Supports Daml-LF 2.x. LF 1.x packages are hash-verified but their contents are not decoded yet.

## Develop

```bash
npm install
npm run dev        # http://localhost:5181
npm run selftest   # decode + diff the bundled sample DARs in Node
npm run build
npm run gen        # regenerate src/gen/lf.js after changing proto/
```

`node scripts/known.mjs <dir-of-dars>` adds the package IDs of every DAR in a folder to `src/known-packages.json` (pass `--fresh` to rebuild it from that folder only). A weekly GitHub Action ([`refresh-known.yml`](.github/workflows/refresh-known.yml)) runs it against `canton-network/splice/daml/dars` and commits any new official IDs, which redeploys the site.
`node scripts/diff.mjs --all <dir-of-dars>` diffs every consecutive version pair and prints any upgrade risks.

## How it works

A `.dar` is a zip. Each `.dalf` inside is a protobuf `Archive` whose `payload` bytes are an `ArchivePayload`; the package ID is the SHA-256 of those payload bytes. The decoder (`src/decoder.js`) uses static protobufjs decoders generated from the official Daml-LF schema (`src/gen/lf.js`, built by `scripts/gen-proto.mjs`). Expression bodies are retyped as raw bytes before generation, which keeps large packages fast and avoids deep recursion. Because nothing is generated at runtime, the site runs under a strict Content-Security-Policy with no `eval` (see `vercel.json`).

## Research

Article: [212 upgrades, nothing removed: what two years of Canton Coin’s Daml code show](https://medium.com/@eylulbaris/212-upgrades-nothing-removed-what-two-years-of-canton-coins-daml-code-show-0c1302a49482).

[`research/`](research/) holds its dataset: every Splice package version (246 DARs, 212 upgrade pairs) built with this decoder, plus the scripts to rebuild it.

## License

Apache-2.0. See `NOTICE` for third-party schema and sample attributions. Not affiliated with Digital Asset or the Canton Foundation.
