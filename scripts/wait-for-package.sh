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
      "Waiting for npm tag "*) ;;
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

# Read both fields from one registry response so the tag and digest cannot race.
verify_npm_tag() {
  local name=$1 version=$2 integrity=$3 channel=$4 metadata observed actual
  if ! metadata=$(npm view --loglevel=error --prefer-online "$name@$channel" version dist.integrity --json 2>&1); then
    if [[ "$metadata" == *'npm error code E404'* ]]; then
      echo "Waiting for npm tag $channel $name@$version (not found)" >&2
    fi
    echo "$metadata" >&2
    return 1
  fi
  observed=$(jq -er '.version' <<< "$metadata") || return 1
  if [[ "$observed" != "$version" ]]; then
    echo "Waiting for npm tag $channel $name@$version (observed $observed)" >&2
    return 1
  fi
  actual=$(jq -r '."dist.integrity"' <<< "$metadata") || return 1
  if [[ "$actual" != "$integrity" ]]; then
    echo "Integrity mismatch for $name@$version (expected $integrity, observed $actual)" >&2
    return 1
  fi
  echo "Verified $name@$version"
}
