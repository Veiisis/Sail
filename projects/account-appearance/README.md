# Account appearance

Adds account storage for web skin and ten Media Bar controls. Each field can inherit its own server default. Includes admin account search, permissions, per-field resets, conflict checks, save/discard and review of older browser preferences.

Settings → Interface edits the current account. Admin → Settings → Appearance manages defaults and individual accounts. Overrides follow an account across browsers and profiles. The settings contract, generated bindings and web changes must travel together.

## Integration

**Base** Silo build 3569. **Earlier layers** skins/sinclair. See the [assembly guide](../../README.md#assemble) for the tested combination. Dependencies describe patch order. Individual layers may share UI files.

- [integration.patch](integration.patch)
- [src/internal/api/handlers/account_appearance_test.go](src/internal/api/handlers/account_appearance_test.go)
- [src/web/src/hooks/useAppearance.ts](src/web/src/hooks/useAppearance.ts)
- [src/web/src/pages/admin-settings/AccountDirectory.tsx](src/web/src/pages/admin-settings/AccountDirectory.tsx)
