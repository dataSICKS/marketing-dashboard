---
name: Workspace type checking after pulls
description: Avoid stale shared-library declarations when checking pulled API changes.
---

After pulling shared API changes, run the root `pnpm run typecheck` before diagnosing missing exports from artifact-only type checks.

**Why:** Artifact-only checks reported missing LINE and opt-out exports after a pull, but the root check rebuilt shared-library declarations and passed without source changes.

**How to apply:** Treat artifact-only missing-export errors as potentially stale declarations until the root check has rebuilt the referenced libraries.
