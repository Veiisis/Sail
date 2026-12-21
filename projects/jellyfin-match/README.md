# Jellyfin Match

Optional Admin series matcher. Compares folders, titles and TVDB, TMDB and IMDb identifiers and flags missing, ambiguous and conflicting rows.

Build with --with-match. Scanning compares only. Applying a single or bulk fix changes Silo metadata and can replace manual edits. Review candidates first. Use a trusted browser and Jellyfin endpoint. This project is not in the default release.

## Integration

**Base** Silo build 3569. **Earlier layers** none. See the [assembly guide](../../README.md#assemble) for the tested combination. Dependencies describe patch order. Individual layers may share UI files.

- [integration.patch](integration.patch)
- [src/web/src/lib/adminJellyfinMatch.test-support.ts](src/web/src/lib/adminJellyfinMatch.test-support.ts)
- [src/web/src/lib/adminJellyfinMatch.test.ts](src/web/src/lib/adminJellyfinMatch.test.ts)
- [src/web/src/lib/adminJellyfinMatch.ts](src/web/src/lib/adminJellyfinMatch.ts)
- [src/web/src/pages/AdminJellyfinMatch.test.tsx](src/web/src/pages/AdminJellyfinMatch.test.tsx)
- [src/web/src/pages/AdminJellyfinMatch.tsx](src/web/src/pages/AdminJellyfinMatch.tsx)
