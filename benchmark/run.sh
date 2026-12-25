#!/bin/sh
set -eu
pin=9daa383b5fe51615248e320759c86a9e100ba5fa
if [ ! -d dist/tau/.git ] || [ "$(git -C dist/tau rev-parse HEAD)" != "$pin" ] || [ -n "$(git -C dist/tau status --porcelain)" ]; then
  echo "Expected a clean tau2-bench checkout at dist/tau ($pin). See benchmark/README.md." >&2
  exit 1
fi
unset PYTHONPATH TAU2_DATA_DIR INSIDE_TAU_TARGET INSIDE_TAU_OUTPUT INSIDE_TAU_PROFILE INSIDE_TAU_BASE INSIDE_TAU_KEY
export LITELLM_LOCAL_MODEL_COST_MAP=True
exec dist/tau/.venv/bin/python benchmark/run.py "$@"
