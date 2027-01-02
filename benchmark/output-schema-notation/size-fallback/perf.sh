set -e
echo 'arm,mode,wasm,gzip,npm,wheel,median_ms,peak_kib' > results/implementation-cost.csv
for mode in normal overflow; do
 for arm in A B C; do PERF=1 node perf.mjs "$arm" "$mode" >> results/implementation-cost.csv; done
done
