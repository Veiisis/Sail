# Sail

A collection of web customizations, plugins and build tools for [Silo](https://github.com/Silo-Server/silo-server). The default assembly targets **Silo build 3569** at [06d028e](https://github.com/Silo-Server/silo-server/commit/06d028e8dfd2412ddc17ac2557e14c5d78919309).

## Projects

| Project | Assembly | Purpose |
|---|---|---|
| [Appearance core](projects/appearance-core/) | Included | Registers the web skin setting, persists it through branding and backup, and wires the initial HTML, React context and Admin form. |
| [Abyss](projects/skins/abyss/) | Included | Full-width desktop Home, floating navigation, drawer, frosted controls and wordmark. |
| [Media Bar](projects/media-bar/) | Included | Classic and Cinematic layouts with logos, metadata, synopsis, Play, Info, favorites and slide controls. |
| [Optional email](projects/optional-email/) | Included | Lets administrators create a user without an email address. |
| [Profile pictures](projects/profile-pictures/) | Included | Adds presets, local preview, upload and removal for self-service profiles and administrator edits. |
| [Sinclair](projects/skins/sinclair/) | Included | The current Solo desktop skin uses theatrical lettering, full-width shelves and four spell motifs. |
| [Account appearance](projects/account-appearance/) | Included | Adds account storage for web skin and ten Media Bar controls. |
| [Jellyfin Match](projects/jellyfin-match/) | Optional | Optional Admin series matcher. |
| [JellyChat](plugins/jellychat/) | Separate plugin | Browser chat through a compatible relay. |

Projects keep new files under their own `src/` folders and edits to existing files in `integration.patch`. The [manifest](integration/manifest.json) orders shared edits. The default seven layers reproduce the reference release. Jellyfin Match is opt-in. JellyChat builds independently.

## Assemble

Use Node.js 24 and Git. From the Sail root, start with a fresh checkout. The assembler uses a temporary Git index. It verifies the complete tree and file hashes, then checks that the generated patch recreates the tree. It does not edit the checkout. Use a new output filename each time.

```sh
git clone https://github.com/Silo-Server/silo-server.git ../silo-server
git -C ../silo-server checkout --detach 06d028e8dfd2412ddc17ac2557e14c5d78919309
node tools/assemble.mjs ../silo-server --out=skin.patch
git -C ../silo-server apply --check "$PWD/skin.patch"
git -C ../silo-server apply "$PWD/skin.patch"
```

For Jellyfin Match, add `--with-match` to the Node command **before applying anything**. The result is a complete alternative patch. Do not stack it on the default patch. Running without `--out` only verifies the assembly.

## Build and test

Silo embeds its web client into the Go binary. With Docker BuildKit, use the patched source from the previous step.

```sh
cd ../silo-server
docker build --build-arg BUILD_NUMBER=3569 --build-arg BUILD_DIRTY=true \
  --build-arg BUILD_REVISION="$(git rev-parse HEAD)" -t sail:3569 .
```

For constrained hosts see the [low-memory builder](tools/low-memory-builder/). See [verification](docs/verification.md) for the baseline, test commands and limits. Test with a separate instance and a backup before adopting a custom image. Revert an otherwise unchanged source checkout with `git -C ../silo-server apply --reverse "$PWD/skin.patch"` from the Sail root.

## Operations and history

- [Updater](tools/silo-updater/) · [Deployment](tools/deployment/) · [Backup and recovery](tools/backup/)
- [Development](docs/development.md) · [Release history](docs/history.md)
- [Standalone Media Bar v3](archive/media-bar-v3/) · [Sinclair Encore](archive/sinclair-encore/) · [Sinclair Duet](archive/sinclair-duet/)

Sail is independent of Silo Media L.L.C. See [notices and artwork credits](NOTICE.md), [AGPL-3.0-or-later](LICENSE) and the [upstream platform exception](PLATFORM-EXCEPTION.md).
