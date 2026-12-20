#!/usr/bin/env bash
# The Maven wrapper downloads Maven once and gives up on any network error.
# Run it before the tests with retries, so they find Maven in ~/.m2.
set -euo pipefail
cd "$(dirname "$0")/../../modular-springboot"
wrapper=./mvnw
if [ "${RUNNER_OS:-}" = Windows ]; then wrapper=./mvnw.cmd; fi
for attempt in 1 2 3 4 5; do
  if "$wrapper" --version; then exit 0; fi
  echo "Maven download failed (attempt $attempt of 5)" >&2
  if [ "$attempt" -lt 5 ]; then sleep "$((attempt * ${RETRY_SECONDS:-10}))"; fi
done
exit 1
