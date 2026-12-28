"""Linux, process peak RSS (includes driver), timings in ns."""

import subprocess, time, sys

print("stage,p50,p95,p99,per_second,callbacks,peak_kib")
for stage in list(map(int, sys.argv[1:])) or [255, *range(17)]:
    p = subprocess.Popen(
        ["target/release/semantic-golf", str(stage), "perf"],
        stdout=subprocess.PIPE,
        text=True,
    )
    peak = 0
    while p.poll() is None:
        time.sleep(0.0001)
        try:
            with open(f"/proc/{p.pid}/status") as f:
                for row in f:
                    if row.startswith("VmHWM:"):
                        peak = max(peak, int(row.split()[1]))
        except (ProcessLookupError, FileNotFoundError):
            pass
    assert p.returncode == 0
    print(stage, *p.stdout.read().split(), peak, sep=",")
