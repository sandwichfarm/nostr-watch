# Agent instructions

## Releases

Every git tag and GitHub release in this repository is named:

```text
@nostrwatch/<package>@<version>
```

For example `@nostrwatch/auditor@0.1.1`. There is no `v` before the version and
the `@nostrwatch/` scope is never dropped.

Rules:

- Tags and releases are created only by Changesets: `changeset publish` creates
  the tag and `changesets/action` in `.github/workflows/publish-package.yml`
  creates the release. To release a package, add a changeset (`pnpm changeset`)
  and merge the "chore: version packages" pull request.
- Never create a tag or a release any other way. That means no
  `gh release create`, no `git tag`, no release action, and no API call, in a
  workflow, in a script or by hand. One version of a package has exactly one tag
  and one release.
- Never add a second step or workflow that creates releases, and never set
  `createGithubReleases: false`.
- Release notes are the package's own `CHANGELOG.md` entry, written by
  Changesets from the changesets in that version. Do not replace them with
  GitHub's generated notes: those list every pull request merged in the
  repository since the previous tag of any package.
- A released package is named `@nostrwatch/<package>`.
- Never publish from a local machine. `pnpm release` only commits and pushes the
  version bump.
- Docker images (`rstate`, `trawler`, `relaymon`) have no tag and no GitHub
  release. A versioned image is published by running the Docker Images workflow
  manually in `tagged` mode.

`scripts/ci/check-release-format.mjs` enforces this. It runs on every pull
request that touches a workflow or a script, and again in the Release workflow
after publishing. Do not weaken it or work around it. If a change needs a
different release format, stop and ask the maintainer.

See [RELEASE.md](RELEASE.md) for the release process.
