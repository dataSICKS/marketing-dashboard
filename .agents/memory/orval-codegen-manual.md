---
name: Orval codegen safeguards
description: How to preserve generated clients and diagnose Orval input-resolution errors caused by invalid OpenAPI YAML.
---

## Rule
Keep Orval output cleanup disabled so a failed generation does not delete the last working generated clients. When Orval reports `Failed to resolve input`, validate the OpenAPI YAML before assuming the path or `import.meta.url` is at fault; quote scalar text containing YAML-significant punctuation such as a colon followed by a space.

**Why:** Orval's YAML loader can wrap a YAML parser exception in the generic input-resolution error. This made an invalid unquoted description look like a configuration-path issue and previously led to unnecessary manual generated-file edits.

**How to apply:** After changing the OpenAPI spec, run the codegen command and the library typecheck. If input resolution fails, fix YAML syntax first; the retained outputs provide a safe fallback while the specification is corrected.

## Numeric query enums
Generated numeric-enum query validators can require numbers without coercing URL strings, even when ordinary integer query validators coerce correctly.

**Why:** A correctly generated client sends an enum such as `7` as the URL string `"7"`, which the generated enum validator can reject despite successful code generation and type checks.

**How to apply:** Normalize scalar numeric query values at the server boundary before generated validation, preserve invalid arrays/objects for rejection, and verify enum query options via HTTP rather than relying only on types.
