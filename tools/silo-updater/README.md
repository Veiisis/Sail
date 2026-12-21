# Managed release updater

This is a parameterized Linux deployment tool for an **existing managed installation**. It expects a release directory, an active Compose file and a matching running container. It is not an installer. The repository ships no live state. Review the [deployment contract](../deployment/) before adapting an existing installation.

Use `SAIL_STATE=/absolute/path/to/state tools/silo-updater/silo-update --status` as root on a configured host. The wrapper runs Python in isolated mode. The manager checks image identity, binary checksum, mounts, web assets, skin and active playback before a switch.

| Command | Effect |
|---|---|
| `--status` | Verify the running release |
| `--check` | Pull the official latest image and compare, without deploying |
| `--recreate` | Restart with the current managed release |
| `--stock` | Replace the custom executable with the matching stock executable |
| `--restore-picker` | Return from stock to its paired custom release |
| no arguments | Attempt an upstream upgrade and build, including a restart when required |

Only build 3569 is verified here. A clean patch application to a future version is not compatibility evidence. Review the release, rebase, and test separately before running an upgrade. [Backup and recovery](../backup/) describes the limits.
