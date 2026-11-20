#!/bin/bash
set -e
pnpm install --frozen-lockfile
pnpm --fail-if-no-match --filter @workspace/db run push-force
