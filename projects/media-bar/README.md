# Media Bar

Classic and Cinematic layouts with logos, metadata, synopsis, Play, Info, favorites and slide controls. Without a featured row, Home can select up to five Recently Added movies and series.

Admin → Settings → Appearance sets the server defaults. On Home, open Customize media bar to change the preset, height, fade, brightness, focus, timing and visible details. The account-appearance layer upgrades the initial browser preferences. The extra test in tests/ is the historical v3 harness and is kept outside the current suite.

## Integration

**Base** Silo build 3569. **Earlier layers** appearance-core, skins/abyss. See the [assembly guide](../../README.md#assemble) for the tested combination. Dependencies describe patch order. Individual layers may share UI files.

- [integration.patch](integration.patch)
- [src/internal/branding/media_bar.go](src/internal/branding/media_bar.go)
- [src/web/src/components/MediaBarPreferences.test.tsx](src/web/src/components/MediaBarPreferences.test.tsx)
- [src/web/src/components/MediaBarSettings.tsx](src/web/src/components/MediaBarSettings.tsx)
- [src/web/src/components/mediaBar.css](src/web/src/components/mediaBar.css)
