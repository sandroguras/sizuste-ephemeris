# npm release guide

Phase 33 uses `sizuste` and `sizuste-core`. Repository URLs retain the original name. GitHub tags and npm versions are separate. There is no registry write in CI. The repository root is private to npm so that an unprepared checkout cannot be published by accident.

## Choose a layout

- Use `sizuste-core` for Western and Vedic chart calculations. Add individual packs only for the other calculations you use.
- Use `sizuste` for the standard data including motion, orbits, sky, stars and minor. Extended dates and minor26 remain separate.
- Install one engine. Match every pack to its exact version. Use Node 24 ESM and the explicit browser subpath for browser integrations. The browser needs the matching metadata and binary as shown in the repository README.

## Rehearse from a clean checkout

Use the Node version in .tool-versions and the committed lockfile. The first install fetches development dependencies. Packing, clean consumer installs and npm dry runs work offline.

```sh
npm ci --ignore-scripts
npm run verify
shasum -a 256 -c data/SHA256SUMS
npm run release:dry-run
```

The manifest in .cache/release/manifest.json lists the exact filenames, versions, licenses, byte counts and SHA-256 hashes. Use only files listed for this build. Older archives may remain in that directory. The audit checks the actual tarballs. Consumer tests cover both layouts, declarations, missing packs, corrupt data and optional loading. The final step invokes [npm publish in dry-run mode](https://docs.npmjs.com/cli/v11/commands/npm-publish/#dry-run) with offline mode and lifecycle scripts disabled. A login warning during rehearsal is expected without credentials.

For an isolated trial copy the desired files to a new project and install by relative path. For example, from a directory containing the candidate core and lunar node archives:

```sh
npm install --offline --ignore-scripts ./sizuste-core-0.39.0-rc.1.tgz ./sizuste-data-nodes31-0.39.0-rc.1.tgz
node --input-type=module -e "import { extendedNodeTT } from 'sizuste-core'; console.log(extendedNodeTT(2400000))"
```

## Verify a release

Run `npm run registry:check` after the dry run. This reads public npm metadata and compares it with the audited archives. A missing name is only a point-in-time observation. Stop for any ownership or integrity conflict. Keep the exact archives and manifest together through publication.

After publication run `npm run registry:verify` against that same directory. It checks the expected distribution tag and tests registry installations from a clean consumer project. Keep these network checks separate from pull request CI.

## Before the first registry release

1. Close the outstanding source permission checks in [the distribution review](PROVENANCE.md#phase-32-distribution-review). Confirm npm account ownership, two-factor access and names. A registry 404 does not reserve a name. If names change, update the resolver, examples and tests together.
2. Review the exact tag, test results, sizes and archive manifest. Keep the reviewed tarballs immutable. For a candidate use the next tag. Keep latest for approved stable releases.
3. After explicit publication approval, release the selected optional packs first, then the engine packages. Verify registry integrity and clean installs of exact versions before promoting tags. Record any partial completion by package and version. Never retry a name/version with different bytes.
4. For later automation configure [npm trusted publishing](https://docs.npmjs.com/trusted-publishers/) for each package with a protected release environment and a separate reviewed workflow. Keep pull request checks read-only. If a bad release escapes, move the affected tag back to the verified version and issue a corrected version.

## Registry states and Bun

A clean 404 is reported as `new`. A lone `0.0.0-stage` is a temporary `placeholder`. Wait and recheck instead of publishing again. A full unpublish record blocks reuse of a previously published version and enforces the [24-hour delay](https://docs.npmjs.com/cli/v11/commands/npm-unpublish/) before reporting a different version as a `retry-candidate`. Neither state proves name ownership or successful release. Only `published` with the expected integrity and distribution tag passes verification. Registry checks remain read-only.

For an offline Bun consumer check run `bun scripts/consumer33.mts` after staging the tarballs. This uses Bun’s installer and runtime in temporary projects with a separate cache and a disabled remote registry. It checks the full engine and the core engine with the lunar node pack. Use Node for the npm lockfile and live registry integrity checks. Do not mix archives from different builds.
