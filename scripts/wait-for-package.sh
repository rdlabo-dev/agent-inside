# Public indexes and tarballs can lag behind a successful publish.
wait_for_package() {
  local retries=20 output status
  while true; do
    if output=$("$@" 2>&1); then
      printf '%s\n' "$output"
      return 0
    else
      status=$?
    fi
    printf '%s\n' "$output" >&2
    case "$output" in
      *'Error: Missing on PyPI: agent_inside-'*|*'ERROR: No matching distribution found for agent-inside=='*|\
      *'404 Not Found - GET https://registry.npmjs.org/@agent-inside/'*) ;;
      *) return "$status" ;;
    esac
    if ((retries == 0)); then return "$status"; fi
    echo "Waiting 30s for registry propagation ($retries retries left)" >&2
    retries=$((retries - 1))
    sleep 30
  done
}
