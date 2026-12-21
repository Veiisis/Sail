# Media Bar for Silo

An unofficial Home carousel for Silo Web. **Classic** frames the artwork above the shelves. **Cinematic** fills the content width and fades into the page. With Abyss on desktop, the navigation sits over the artwork.

This repository distributes the **v3 source patch** for [Silo build 3569](https://github.com/Silo-Server/silo-server/tree/06d028e8dfd2412ddc17ac2557e14c5d78919309). It includes the Default/Abyss skin picker, the Home carousel, server defaults, and personal controls. It requires a rebuild of Silo. It does not install into Jellyfin or modify a running server.

## Using the bar

- In **Admin → Settings → Appearance → Media bar defaults**, choose a preset, adjust the controls, and save. The default applies across web skins.
- On **Home**, hover over the banner or focus it with the keyboard and open **Customize media bar**. Adjust height, bottom fade, brightness, vertical focus, timing, artwork, metadata, synopsis, and rotation.
- Personal settings live in browser storage, shared by accounts using the same browser profile and site. **Use server defaults** clears that override. **Restore built-in Classic** resets the admin draft.
- When no featured section is configured, Home can use up to five movies and series with backdrops from Recently Added.

## Apply to a fresh checkout

Use Git and Node.js 24. Start in the root of this repository. The commands below use a sibling directory for Silo.

```sh
git clone https://github.com/Silo-Server/silo-server.git ../silo-server
git -C ../silo-server checkout --detach 06d028e8dfd2412ddc17ac2557e14c5d78919309
node tools/apply.mjs ../silo-server --check
node tools/apply.mjs ../silo-server
```

The helper verifies the revision, working tree, and patch checksum before applying. The [patch](patches/media-bar.patch) contains both Go and React changes. It already includes the skin picker, so start from upstream rather than stacking it over a customized checkout.

## Build

Silo embeds the web bundle in the server binary. For a local image with Docker BuildKit, use the upstream Dockerfile from the patched tree. This example builds an image only.

```sh
cd ../silo-server
docker build --build-arg BUILD_NUMBER=3569 --build-arg BUILD_DIRTY=true \
  --build-arg BUILD_REVISION="$(git rev-parse HEAD)" -t media-bar:3569-v3 .
```

**Low-memory alternative.** From the Media Bar repo root, the following builds the frontend separately and supplies it to BuildKit as a named context. Use a disposable clean build tree with Node 24 and pnpm 10.34.10. The helper temporarily replaces translation catalogs during bundling, restores them in the output, and checks the number restored. It leaves `web/.skin-catalogs` and `web/vite.skin.config.ts` in the build tree and refuses to overwrite them. This limits frontend memory only. The Docker Go build may still need more memory.

```sh
bar="$PWD"
cd ../silo-server/web
pnpm install --frozen-lockfile
node "$bar/tools/web-build.mjs"
cd ..
docker buildx build --load --build-context frontend_dist=./web/dist \
  --build-arg BUILD_NUMBER=3569 --build-arg BUILD_DIRTY=true \
  --build-arg BUILD_REVISION="$(git rev-parse HEAD)" -t media-bar:3569-v3 .
```

Test on a separate instance before switching an existing service. Retain the previous image and back up persistent data. To undo the source change on an otherwise unchanged checkout, run `git -C ../silo-server apply --reverse "$PWD/patches/media-bar.patch"` from this repo.

## Tests

From the Media Bar root, with the upstream build dependencies installed and the web bundle built, run these in a disposable checkout. The extra integration test belongs alongside the patched components.

```sh
cp tests/MediaBarHome.test.tsx ../silo-server/web/src/components/
cd ../silo-server
go test -p 1 -run 'TestWebSkinRoundtrip|TestSkinPickerSettingsSave' ./internal/branding ./internal/api/handlers
cd web
pnpm exec vitest run --maxWorkers=1 --no-file-parallelism src/components/HeroBanner.hold.test.tsx src/components/MediaBarPreferences.test.tsx src/components/MediaBarHome.test.tsx
```

## Credits and license

Based on [Silo](https://github.com/Silo-Server/silo-server) and inspired by [Jellyfin Media Bar](https://github.com/IAmParadox27/jellyfin-plugin-media-bar) and [Abyss for Jellyfin](https://github.com/AumGupta/abyss-jellyfin). The Abyss stylesheet retains its MIT notice. Silo is a trademark of Silo Media L.L.C. This project is independent.

See [AGPL-3.0-or-later](LICENSE), the upstream [platform exception](PLATFORM-EXCEPTION.md), and [trademark guidelines](https://github.com/Silo-Server/silo-server/blob/06d028e8dfd2412ddc17ac2557e14c5d78919309/TRADEMARK.md).
