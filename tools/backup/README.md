# Backup and recovery

The updater's version-change path saves Compose and runtime.env privately, stops the server, then copies the bundled postgres, redis and meilisearch directories. This is a cold recovery copy for that upgrade. It does not back up external avatar storage or media. Same-image changes have no automatic cold copy.

Before deploying, keep an independent backup of the full configuration, state, release metadata, previous binary and image digest, avatar storage and any external volumes. Test restoring to an isolated host. Never publish runtime.env or database files.

For a failed same-image switch the manager restores the previous Compose file. If a different version started, review database migrations before recovery. Do not start an older binary against a potentially migrated database. Restore a consistent backup with all dependent services stopped. Never run two servers on the same data.
