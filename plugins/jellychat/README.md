# JellyChat for Silo — 0.1.0

Native Silo HTTP routes plugin, for Linux AMD64, built against Silo plugin SDK
v0.40.0 (Silo build 3569's SDK). It uses the JellyChat 1.5 relay's /v1 room/account
API; the Jellyfin .NET DLL is not used.

The public template uses the plugin ID `sail.jellychat` and example addresses. An existing installation with a different plugin ID may have separate pairing state. No relay data, keys, built binary or Discord bot are included. Review the relay and SDK requirements before installation.

## Installation and configuration

1. Silo Admin → Plugins → upload the compiled `jellychat-silo` binary (or the
   packaged ZIP). Enable the plugin if required. Silo verifies its manifest and
   serves pages through its built-in authenticated plugin content proxy.
2. Open **JellyChat setup** under the admin plugin navigation. Enter the origin
   of your relay (e.g. a private LAN IP with port 9100, or HTTPS).
3. Recommended: create a separate Discord setup channel and run
   `/jellychat link` there. Paste its one-time code. Existing setup channels are
   already paired and cannot be paired a second time. Alternatively import the
   existing installation's key to share its room set; do not post it in chat.
   The key is saved in Silo's encrypted plugin instance state. Avoid HTTP except
   on a trusted private LAN.
4. Open **JellyChat** under the user plugin navigation, after choosing a Silo
   profile. Users run `/jellychat me` in the linked setup channel and enter the
   personal code. A Discord room owner must add them to a private JellyChat
   room as usual. Existing Jellyfin-specific direct viewer memberships do not
   grant Silo access automatically.
5. A separate chat tab/window may be kept open while watching. Pop out opens a
   compact window. It is not an embedded overlay inside the Silo video player.

The plugin does not create or modify Discord rooms, upload viewer directories,
or unlink an existing relay installation. It keeps the existing relay's
authorization checks for room listing, reads, writes and member directories.
Profiles receive independent relay IDs derived from an installation namespace,
account and verified profile. The client identity fence rejects requests from
an old tab after the launch cookie/profile changes. No relay credentials enter
the user interface or logs. The administrative input is password-masked, and
only the relay endpoint receives its key.

## Features and limitations

- Private room discovery, chronological Discord messages, room member directory,
  text and JPEG/PNG/GIF/WebP attachments (2 MiB), manual Discord account pairing,
  and disconnect.
- Polling approximately every 3 seconds when a room is selected. Room
  discovery every 12 seconds. Network errors clear displayed history until
  access can be rechecked. No WebSocket / SSE through Silo's buffered plugin RPC.
- One relay connection per plugin instance. Browser plugin page only; native
  TV/mobile apps, playback HUD injection, GIF search, custom emoji picker,
  viewing-title disclosure and Jellyfin account migration not implemented.
- Opening another plugin launch for a different profile may require reopening
  JellyChat. Silo controls the launch cookie and its expiry.
- This plugin runs on a self-hosted installation and is independent of the core patch. No Silo executable or database changes are necessary.

## Build and test

Use Go 1.26 or newer, with network or module cache:

```sh
go mod tidy
go test ./...
CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -trimpath -ldflags="-s -w" -o jellychat-silo .
./jellychat-silo manifest
```

The manifest command reports the executable's checksum. Unit tests exercise
authorization, identity scoping, message validation, admin restrictions and
relay origin validation using an isolated mock relay.
