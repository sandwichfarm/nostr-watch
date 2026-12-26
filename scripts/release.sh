#!/bin/bash
set -e

echo "Running changeset version bump..."
pnpm exec changeset version

if [[ -n $(git status --porcelain) ]]; then
  git add .
  git commit -m "chore: version packages"
  CURRENT_BRANCH=$(git rev-parse --abbrev-ref HEAD)
  git push origin "$CURRENT_BRANCH"
  echo "Version bump committed and pushed."
else
  echo "No changes to commit."
fi

# Publishing, tags and GitHub releases happen only in the Release workflow
# (.github/workflows/publish-package.yml). See AGENTS.md.
