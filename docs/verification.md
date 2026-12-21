# Reference verification

The reference release is `3569-accounts`. The running executable checksum matched the release manifest. The active patch, saved release candidate and staged source diff matched one another. Checksums below refer to that snapshot. No production binaries, account preferences or database exports are included.

| Evidence | SHA |
|---|---|
| Upstream Git revision | `06d028e8dfd2412ddc17ac2557e14c5d78919309` |
| Patched Git tree | `1fe72d032dfa146cdfe97b4fc35e422c49d912c1` |
| 40-path content digest | `de7b842fb0b4403ce8993704df9f15f3520ef4c450284d7201f13d995eb63ca5` |
| Original deployed patch SHA-256 | `0e556916001bb028746a903b9257745bafd93282ecee91fc676fd09cc5b03f3e` |
| Reference executable SHA-256 | `3b5d84f9e52e548be06eec2d191d5e432f1e9b34c23278aec94ca68e16620e29` |

The aggregate hashes lines of the form `sha256  path` with a final LF, in Git path order. The assembler verifies every path, the aggregate, the entire Git tree, and a patch round trip. The generated patch uses full object IDs so its bytes can differ from the original diff. The optional matcher is applied after that baseline check. Source equivalence does not prove reproducible binaries or identical server configuration.

From the patched upstream tree with the pinned dependencies and web assets built, run:

```sh
go test -p 1 -run 'TestWebSkinRoundtrip|TestSkinPickerSettingsSave|TestAccountAppearance|TestBatchAdminAccountSettingsIsAllOrNothing' ./internal/branding ./internal/api/handlers
cd web
pnpm exec vitest run --maxWorkers=1 --no-file-parallelism src/components/HeroBanner.hold.test.tsx src/components/MediaBarPreferences.test.tsx
```

For the optional matcher, also run `pnpm exec vitest run src/lib/adminJellyfinMatch.test.ts src/pages/AdminJellyfinMatch.test.tsx` in web. For the plugin use its own README. The reference build recorded 29 frontend tests passing plus the Go appearance tests. Those historical results are separate from the assembly checks.
