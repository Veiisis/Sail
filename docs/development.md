# Working on a project

Start with a clean, pinned Silo checkout. Use the manifest order. Added files mirror paths from the Silo root. Each integration patch is the difference from the preceding layers, so later layers may edit earlier additions. For example, Media Bar provides the settings UI, then Account Appearance extends it. A skin registration change may touch the same admin form.

Use a disposable branch to commit each layer separately. Edit the owning layer and replay later commits. Regenerate the affected diffs with Git binary support. Recalculate file hashes from reviewed source when intentionally changing the reference release. Do not manually bypass the tree check to force a build. Keep optional components out of the baseline.

Verify Home, library isolation, keyboard and reduced motion, skin changes, account switching, server fallback, profile uploads and administrator privileges on a test instance. Do not commit instance data or credentials.
