# Appearance core

Registers the web skin setting, persists it through branding and backup, and wires the initial HTML, React context and Admin form. The default theme is the fallback.

Admin → Settings → Appearance → Web skin. Check the initial page and a reload. Core and Abyss are paired because the provider imports the stylesheet.

## Integration

**Base** Silo build 3569. **Earlier layers** none. See the [assembly guide](../../README.md#assemble) for the tested combination. Dependencies describe patch order. Individual layers may share UI files.

- [integration.patch](integration.patch)
- [src/internal/api/handlers/webskin_test.go](src/internal/api/handlers/webskin_test.go)
- [src/internal/branding/webskin_test.go](src/internal/branding/webskin_test.go)
