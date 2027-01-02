set -eu
for arm in A D; do PYTHONPATH="../../../dist/$arm" python python_sdk.py "$arm"; done
