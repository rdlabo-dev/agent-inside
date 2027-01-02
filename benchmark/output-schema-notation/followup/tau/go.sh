#!/bin/sh
set -eu
lab=$(cd "$(dirname "$0")" && pwd -P)
export PYTHONDONTWRITEBYTECODE=1 LITELLM_LOCAL_MODEL_COST_MAP=True
export PYTHONPATH="$lab:$PWD/benchmark"
export PILOT_DIR="$PWD/dist/notation-633"
unset OPENAI_API_KEY INSIDE_TAU_TARGET INSIDE_TAU_BASE NOTATION_ARM
exec dist/tau/.venv/bin/python "$lab/pilot.py" "$@"
