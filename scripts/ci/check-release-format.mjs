#!/usr/bin/env node
/**
 * Guard the release format: every git tag and GitHub release is named
 * `@nostrwatch/<package>@<version>` and is created by `changeset publish` and
 * changesets/action in .github/workflows/publish-package.yml. Nothing else.
 *
 *   node scripts/ci/check-release-format.mjs
 *     Static check, run on pull requests. Fails when a workflow, script or
 *     package.json creates tags or releases some other way, when changesets is
 *     told not to create releases, or when a released package is not named
 *     `@nostrwatch/<package>`.
 *
 *   PUBLISHED_PACKAGES='[{"name":"@nostrwatch/x","version":"1.2.3"}]' \
 *   GITHUB_REPOSITORY=owner/repo node scripts/ci/check-release-format.mjs --published
 *     Run by the Release workflow after publishing. Fails unless each package
 *     has exactly one release, named `@nostrwatch/<package>@<version>`.
 *
 * Dependency-free (Node built-ins, `git`, and `gh` for --published).
 */

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const SELF = "scripts/ci/check-release-format.mjs";
const RELEASE_WORKFLOW = ".github/workflows/publish-package.yml";
const NAME_RE = /^@nostrwatch\/[a-z0-9][a-z0-9-]*$/;
const TAG_RE = /^@nostrwatch\/[a-z0-9][a-z0-9-]*@\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;

const errors = [];

function git(...args) {
  return execFileSync("git", args, { encoding: "utf8" });
}

// --- Static check ---------------------------------------------------------

const FORBIDDEN = [
  [/\bgh\s+release\s+(create|edit|upload)\b/, "creates or edits a GitHub release with gh"],
  [/\bgit\s+tag\b(?!\s+(--list|-l|--sort|--points-at|--contains|--merged)\b)/, "creates a git tag"],
  [/softprops\/action-gh-release|actions\/create-release|ncipollo\/release-action|marvinpinto\/action-automatic-releases|release-please|semantic-release/, "uses another release tool"],
  [/createGithubReleases\s*:\s*['"]?false/, "turns off the releases changesets/action creates"],
  [/generate[-_]notes|generate_release_notes/, "generates release notes outside changesets"],
  [/\brepos\/[^\s'"]+\/releases\b[^\n]*(-X\s*POST|--method[= ]POST|-f\s+tag_name)|\bcreateRelease\s*\(/, "creates a GitHub release through the API"],
];

function checkStatic() {
  const files = git("ls-files", "--", ".github/workflows", "scripts", "package.json")
    .split("\n")
    .filter((f) => f && f !== SELF);

  for (const file of files) {
    const lines = readFileSync(file, "utf8").split("\n");
    lines.forEach((line, i) => {
      for (const [re, what] of FORBIDDEN) {
        if (re.test(line)) errors.push(`${file}:${i + 1}: ${what}: ${line.trim()}`);
      }
    });
  }

  const users = files.filter(
    (f) => f.startsWith(".github/workflows/") && /uses:\s*changesets\/action@/.test(readFileSync(f, "utf8")),
  );
  if (users.length !== 1 || users[0] !== RELEASE_WORKFLOW) {
    errors.push(
      `changesets/action must be used by ${RELEASE_WORKFLOW} and no other workflow (found: ${users.join(", ") || "none"})`,
    );
  }

  // The tag is `<package name>@<version>`, so the name decides the format.
  const { ignore = [] } = JSON.parse(readFileSync(".changeset/config.json", "utf8"));
  const ignored = new Set(ignore);
  const manifests = git("ls-files", "--", "package.json", "*/package.json")
    .split("\n")
    .filter((f) => f && !f.includes("node_modules/"));
  for (const file of manifests) {
    let pkg;
    try {
      pkg = JSON.parse(readFileSync(file, "utf8"));
    } catch {
      continue; // fixtures and templates that are not valid JSON
    }
    if (!pkg.name || !pkg.version || pkg.private || ignored.has(pkg.name)) continue;
    if (!NAME_RE.test(pkg.name)) {
      errors.push(`${file}: released package "${pkg.name}" must be named @nostrwatch/<package>`);
    }
  }
}

// --- Post-publish check ---------------------------------------------------

function ghApi(path) {
  try {
    return JSON.parse(
      execFileSync("gh", ["api", path], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }),
    );
  } catch (err) {
    if (/HTTP 404/.test(String(err.stderr))) return null;
    throw err;
  }
}

function checkPublished() {
  const repo = process.env.GITHUB_REPOSITORY;
  if (!repo) throw new Error("GITHUB_REPOSITORY is not set");
  const published = JSON.parse(process.env.PUBLISHED_PACKAGES || "[]");

  for (const { name, version } of published) {
    const tag = `${name}@${version}`;
    if (!TAG_RE.test(tag)) {
      errors.push(`${tag}: not in the form @nostrwatch/<package>@<version>`);
      continue;
    }
    const release = ghApi(`repos/${repo}/releases/tags/${encodeURIComponent(tag)}`);
    if (!release) errors.push(`${tag}: changesets/action did not create this release`);
    else if (release.name !== tag) errors.push(`${tag}: release is titled "${release.name}"`);

    const bare = name.replace("@nostrwatch/", "");
    for (const other of [`${bare}@v${version}`, `${bare}@${version}`, `${name}@v${version}`, `v${version}`]) {
      if (ghApi(`repos/${repo}/git/ref/tags/${encodeURIComponent(other)}`)) {
        errors.push(`${tag}: a second tag "${other}" exists for this version`);
      }
    }
  }
  console.log(`Checked ${published.length} published package(s).`);
}

// --------------------------------------------------------------------------

if (process.argv.includes("--published")) checkPublished();
else checkStatic();

if (errors.length) {
  console.error("Release format check failed:");
  for (const e of errors) console.error(`  - ${e}`);
  console.error(
    "\nTags and releases are named @nostrwatch/<package>@<version> and are created only by" +
      `\nchangesets in ${RELEASE_WORKFLOW}. See AGENTS.md.`,
  );
  process.exit(1);
}
console.log("Release format check passed.");
