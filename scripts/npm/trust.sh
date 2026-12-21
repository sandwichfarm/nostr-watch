#!/usr/bin/env bash
# Make every public workspace package trust the Release workflow, so it can publish to npm with
# GitHub OIDC and no token (.github/workflows/publish-package.yml).
#
#   scripts/npm/trust.sh            add the trusted publisher where it is missing
#   scripts/npm/trust.sh --dry-run  show what would change
#
# Needs npm >= 11.5 and an npm login that owns the packages. npm asks for 2FA on each change; in
# the browser prompt, tick "don't ask again for 5 minutes" to get through the list in one go.
# Trust can only be added to a package that is already on npm: publish a new package once by hand first.
set -euo pipefail

REPO="sandwichfarm/nostr-watch"
WORKFLOW="publish-package.yml"
DRY_RUN=""
[[ "${1:-}" == "--dry-run" ]] && DRY_RUN="--dry-run"

cd "$(git rev-parse --show-toplevel)"

npm trust --help >/dev/null 2>&1 || { echo "npm $(npm --version) has no 'npm trust'; update to npm >= 11.5" >&2; exit 1; }
npm whoami >/dev/null 2>&1 || npm login

packages=$(pnpm ls -r --depth -1 --json | node -e '
  let s = ""
  process.stdin.on("data", (d) => (s += d)).on("end", () => {
    for (const p of JSON.parse(s)) if (p.name && !p.private) console.log(p.name)
  })')

added=0 skipped=0 failed=()
for pkg in $packages; do
  if ! npm view "$pkg" name >/dev/null 2>&1; then
    echo "✗ $pkg is not on npm yet: publish it once by hand, then re-run"
    failed+=("$pkg")
    continue
  fi
  if grep -q "$WORKFLOW" <<<"$(npm trust list "$pkg" 2>/dev/null || true)"; then
    echo "· $pkg already trusts $WORKFLOW"
    skipped=$((skipped + 1))
    continue
  fi
  echo "→ $pkg"
  if npm trust github "$pkg" --file "$WORKFLOW" --repository "$REPO" --allow-publish --yes $DRY_RUN; then
    added=$((added + 1))
  else
    failed+=("$pkg")
  fi
done

echo
echo "added $added, already set $skipped, failed ${#failed[@]}"
if ((${#failed[@]})); then
  printf '  %s\n' "${failed[@]}"
  exit 1
fi
echo "Re-run the failed Release job: gh run rerun <run-id> --failed"
