set -eu
for arm in A D; do
 node contract.mjs "$arm"
 PYTHONPATH="../../../dist/$arm" python checks.py "$arm"
 (cd ../../..; export PYTHONPATH="$PWD/dist/$arm"; for name in plugins plugin_controls stream agent; do python "test/$name.py"; done)
done
