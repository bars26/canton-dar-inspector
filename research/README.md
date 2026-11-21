# Research: how the Splice Daml packages changed, 2024–2026

Data and scripts behind the article *"212 upgrades, nothing removed: what two years of Canton Coin's Daml code show"*.

Everything here is reproducible from public data. No ledger access, API key or account is needed.

## Source

- All 246 DAR files in [`canton-network/splice/daml/dars`](https://github.com/canton-network/splice/tree/main/daml/dars), as of commit [`e9a539e`](https://github.com/canton-network/splice/commit/e9a539e08389d8e2375ca74218205abc7907a069) (2026-10-29, the latest change to that folder when this was checked on 2026-11-21).
- Dates are the day each DAR file was **first added to the Splice repository** (`git log --diff-filter=A`). That is when the code was published, not when Super Validators voted to use it on MainNet, which usually happens later.

## Files

| File | What it is |
|---|---|
| `extract.mjs` | Decodes every DAR with the same decoder the [DAR Inspector](https://canton-dar-inspector.vercel.app) uses, then diffs each version against the previous one of the same package. |
| `dar-dates.sh` | Prints the first-added date of every DAR from the Splice git history. |
| `dar-dates.txt` | Output of `dar-dates.sh` used for the article. |
| `data/versions.csv` | One row per package version: package ID, Daml-LF version, SDK, counts of modules, templates, choices and types, number of bundled dependencies, and which token standard (CIP-56) interfaces its templates implement. |
| `data/changes.csv` | One row per change between consecutive versions: template, choice, field, constructor or data type added; interface implementations added; dependency changes; any upgrade-risk flags. |
| `data/summary.json` | Totals per package family. |

## Reproduce

```sh
npm ci
# 1. Get the DARs (sparse checkout, about 210 MB)
git clone --filter=blob:none --sparse https://github.com/canton-network/splice.git /tmp/splice
git -C /tmp/splice sparse-checkout set daml/dars
git -C /tmp/splice checkout e9a539e08389d8e2375ca74218205abc7907a069
# 2. Dates (optional, the committed dar-dates.txt is the one used)
sh research/dar-dates.sh > research/dar-dates.txt
# 3. Build the dataset
node research/extract.mjs /tmp/splice/daml/dars research/dar-dates.txt
```

Any single result can also be checked by hand: open two versions in the [Compare tab](https://canton-dar-inspector.vercel.app) of the DAR Inspector.

## Method and limits

- Each package version is compared with the previous version of the same package (212 pairs across 34 package families; 16 families have only one version).
- Types are compared by their rendered form, ignoring package IDs. A type that only moved to a newer dependency is counted as unchanged; a version where nothing but dependencies changed is a "dependency-only" release.
- The upgrade-risk check flags removed templates, choices, fields and constructors, changed types, non-Optional new fields, reordering and similar changes that [Smart Contract Upgrades](https://docs.canton.network/appdev/deep-dives/smart-contract-upgrade) would reject. It is a structural heuristic. The compiler's own upgrade check (`dpm`/`damlc`) is the authority.
- Signatories, controllers and choice bodies are compiled expressions and are not analysed.
- Not affiliated with Digital Asset, the Canton Foundation or the Splice maintainers.
