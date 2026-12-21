# Optional email

Lets administrators create a user without an email address. Username is required. A supplied email still goes through validation.

Check the administrator create-user form with an empty address and a malformed address. The API, handler and form tests belong to the same change.

## Integration

**Base** Silo build 3569. **Earlier layers** none. See the [assembly guide](../../README.md#assemble) for the tested combination. Dependencies describe patch order. Individual layers may share UI files.

- [integration.patch](integration.patch)
