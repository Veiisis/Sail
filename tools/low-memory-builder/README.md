# Single-worker builder

Requires Linux, Bash, Git, Docker and network access. From the Sail root, generate a verified patch with the assembler first. The following example uses a new scratch directory. It produces a Linux executable and does not restart a service.

```sh
work=$(mktemp -d)
rev=06d028e8dfd2412ddc17ac2557e14c5d78919309
stamp=$(git -C ../silo-server show -s --format=%cI "$rev")
SAIL_PATCH="$PWD/skin.patch" bash tools/low-memory-builder/build.sh "$work" "$rev" 3569 "$stamp"
ls -lh "$work/silo-new"
```

The script fetches the pinned source, checks the patch, installs locked web dependencies and builds one stage at a time. Web and Go containers use one CPU and limits of 2250 and 2304 MiB. The host memory preflight reserves headroom for other services. The web helper temporarily replaces locale catalogs during minification and restores and verifies them before embedding. It is meant for disposable builds and skips TypeScript checking. Run the separate tests and type checks when changing source. Use a matching runtime image with the required shared libraries.
