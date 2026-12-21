# Profile pictures

Adds presets, local preview, upload and removal for self-service profiles and administrator edits. The uploader accepts JPEG, PNG and WebP up to 10 MiB.

Check the profile editor and Admin user profile menu. External avatar storage is optional and lives outside the patch. Supplemental tests go next to userProfiles.ts and ProfileEditorDialog.tsx respectively.

## Integration

**Base** Silo build 3569. **Earlier layers** none. See the [assembly guide](../../README.md#assemble) for the tested combination. Dependencies describe patch order. Individual layers may share UI files.

- [integration.patch](integration.patch)
