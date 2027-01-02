set -e
for arm in A B C; do
 PYTHONPATH="../../../dist/$arm" python parity.py "$arm"
done
