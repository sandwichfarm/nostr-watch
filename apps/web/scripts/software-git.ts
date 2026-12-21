/**
 * Reads each software family's git repository: `node --experimental-strip-types scripts/software-git.ts`
 * (`pnpm build` runs it after the snapshot). For every family whose relays report an https repository, keeps a
 * treeless bare clone in .cache/software-git/ (fetched again on later builds), and writes its tags, latest commits,
 * weekly commit counts and the commits its reported versions name to .cache/software-git.json.
 *
 * A NIP-34 repository (a gitworkshop.dev page or a nostr:// remote) is found on nostr: its maintainer's announcement
 * (kind 30617) names the https clone URLs, tried in order.
 *
 * Repository URLs come from relays, so they are untrusted: https only, no credentials or ports, a public address,
 * no redirects, no prompts, a time limit and a size cap per repository. Never fails the build: a repository that
 * can't be read keeps what an earlier build read, else the family shows no git section.
 * NW_SYNTHETIC_DNS=on: the resolver answers with placeholder addresses (src/snapshot/media.ts › publicTarget).
 * Off under NW_PROFILE=test and with NW_SOFTWARE_GIT=off. Options: --snapshot <file> --out <file>.
 */
import { execFile } from 'node:child_process'
import { lookup } from 'node:dns/promises'
import { createHash } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { publicTarget } from '../src/snapshot/media.ts'
import {
  GIT_LIMITS,
  SOFTWARE_GIT_FILE,
  readSoftwareGit,
  softwareGitSchema,
} from '../src/snapshot/software-git.ts'
import {
  cleanName,
  clip,
  repoAddress,
  versionHashes,
  type NgitSource,
  type SoftwareGit,
} from '../src/domain/software-git.ts'
import { NGIT_RELAYS, NIP34, ngitAddress, readNgit, type NgitAddress } from '../src/snapshot/ngit.ts'
import { applesauceIo, type RelayIo } from '../src/snapshot/nip66/io.ts'
import { resolveNip05 } from '../src/security/nip05-resolve.ts'

const web = fileURLToPath(new URL('../', import.meta.url))
const arg = (name: string) => {
  const i = process.argv.indexOf(name)
  return i > 0 ? process.argv[i + 1] : undefined
}
const snapPath = arg('--snapshot') ?? join(web, '.cache', 'snapshot.json')
const outPath = arg('--out') ?? join(web, '.cache', SOFTWARE_GIT_FILE)
const repos = join(web, '.cache', 'software-git')

if (process.env.NW_PROFILE === 'test' || process.env.NW_SOFTWARE_GIT === 'off') {
  console.log('software-git: skipped')
  process.exit(0)
}
if (!existsSync(snapPath)) {
  console.log('software-git: no snapshot, skipped')
  process.exit(0)
}

type Relay = { software: { family: string | null; url: string | null } }
type Software = { family: string; url: string | null; versions: Record<string, number> }
const snap = JSON.parse(readFileSync(snapPath, 'utf8')) as { relays: Relay[]; software: Software[] }
const previous = readSoftwareGit(existsSync(outPath) ? safeJson(readFileSync(outPath, 'utf8')) : null)
mkdirSync(repos, { recursive: true })

function safeJson(s: string): unknown {
  try {
    return JSON.parse(s)
  } catch {
    return null
  }
}

// a family's repository: the most common https URL its relays report (as the family page shows it), else its own
function familyRepo(s: Software): string | null {
  const c = new Map<string, number>()
  for (const r of snap.relays)
    if (r.software.family === s.family && r.software.url && /^https?:\/\//.test(r.software.url))
      c.set(r.software.url, (c.get(r.software.url) ?? 0) + 1)
  return [...c].sort((a, b) => b[1] - a[1])[0]?.[0] ?? s.url
}

// git never reads the user's or system config, never prompts, speaks https only and follows no redirects
const GIT_ENV = {
  PATH: process.env.PATH ?? '/usr/bin:/bin',
  HOME: repos,
  GIT_TERMINAL_PROMPT: '0',
  GIT_ALLOW_PROTOCOL: 'https',
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_CONFIG_GLOBAL: '/dev/null',
  LC_ALL: 'C',
}
const GIT_CONFIG = [
  '-c',
  'http.followRedirects=false',
  '-c',
  'core.hooksPath=/dev/null',
  '-c',
  'credential.helper=',
  '-c',
  'protocol.allow=never',
  '-c',
  'protocol.https.allow=always',
]

function git(args: string[], gitDir?: string): Promise<string> {
  const full = [...GIT_CONFIG, ...(gitDir ? ['--git-dir', gitDir] : []), ...args]
  return new Promise((resolve, reject) =>
    execFile(
      'git',
      full,
      { env: GIT_ENV, timeout: GIT_LIMITS.timeoutMs, killSignal: 'SIGKILL', maxBuffer: 32 * 1024 * 1024 },
      (err, stdout) => (err ? reject(err) : resolve(stdout)),
    ),
  )
}

function dirBytes(dir: string): number {
  let n = 0
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name)
    n += e.isDirectory() ? dirBytes(p) : e.isFile() ? statSync(p).size : 0
  }
  return n
}

async function publicHost(host: string): Promise<boolean> {
  try {
    const addrs = await lookup(host, { all: true })
    return publicTarget(
      host,
      addrs.map((a) => a.address),
      process.env.NW_SYNTHETIC_DNS === 'on',
    )
  } catch {
    return false
  }
}

// a failed clone's leftovers: only ever a <hex>.tmp-<pid> folder directly inside the repos folder
function removeTmp(tmp: string) {
  if (
    !existsSync(tmp) ||
    !/^[0-9a-f]{16}\.tmp-\d+$/.test(tmp.slice(repos.length + 1)) ||
    !tmp.startsWith(`${repos}/`)
  )
    return
  rmSync(tmp, { recursive: true, force: true })
}

const REFSPECS = ['+refs/heads/*:refs/heads/*', '+refs/tags/*:refs/tags/*']

/** A fresh treeless bare clone, or the existing one fetched again. Returns the git dir. */
async function sync(clone: string): Promise<string> {
  const id = createHash('sha256').update(clone).digest('hex').slice(0, 16)
  const dir = join(repos, `${id}.git`)
  if (existsSync(join(dir, 'HEAD'))) {
    await git(['fetch', '--quiet', '--prune', '--force', '--no-write-fetch-head', 'origin', ...REFSPECS], dir)
  } else {
    // clone beside the target and move it in only once complete, so a killed clone never looks like a repo
    const tmp = join(repos, `${id}.tmp-${process.pid}`)
    try {
      await git(['clone', '--quiet', '--bare', '--filter=tree:0', '--no-tags', '--', clone, tmp])
      await git(['fetch', '--quiet', '--force', '--no-write-fetch-head', 'origin', ...REFSPECS], tmp)
      renameSync(tmp, dir)
    } finally {
      removeTmp(tmp)
    }
  }
  if (dirBytes(dir) > GIT_LIMITS.bytes) throw new Error(`over ${GIT_LIMITS.bytes} bytes`)
  return dir
}

const SEP = '\u001f'

/** The repository's git data, and the names of all its tags (`tags` holds the newest). */
async function read(
  dir: string,
  web: string,
  hashes: string[],
  now: number,
): Promise<{ git: SoftwareGit; names: string[] }> {
  const log = async (args: string[]) =>
    (await git(['log', `--format=%H${SEP}%ct${SEP}%an${SEP}%s`, ...args], dir))
      .split('\n')
      .filter(Boolean)
      .map((l) => {
        const [sha, ct, author, subject] = l.split(SEP)
        return {
          sha: sha!,
          at: Number(ct),
          author: clip(author ?? '', GIT_LIMITS.author),
          subject: clip(subject ?? '', GIT_LIMITS.subject),
        }
      })
  const commits = await log(['-n', String(GIT_LIMITS.commits), 'HEAD'])
  const head = commits[0]
  if (!head) throw new Error('no commits')
  const refs = (
    await git(
      [
        'for-each-ref',
        `--format=%(refname:strip=2)${SEP}%(objecttype)${SEP}%(objectname)${SEP}%(committerdate:unix)${SEP}%(*objecttype)${SEP}%(*objectname)${SEP}%(*committerdate:unix)`,
        'refs/tags',
      ],
      dir,
    )
  )
    .split('\n')
    .filter(Boolean)
  const tags = refs
    .flatMap((l) => {
      const [name, type, sha, ct, dtype, dsha, dct] = l.split(SEP)
      const c = type === 'commit' ? { sha, at: ct } : dtype === 'commit' ? { sha: dsha, at: dct } : null
      return c && name ? [{ name: cleanName(name), sha: c.sha!, at: Number(c.at) }] : []
    })
    .sort((a, b) => b.at - a.at)
    .slice(0, GIT_LIMITS.tags)
  const count = Number((await git(['rev-list', '--count', 'HEAD'], dir)).trim()) || commits.length
  const start = now - 52 * 7 * 86400
  const weeks = Array<number>(52).fill(0)
  for (const ct of (await git(['log', `--since=@${start}`, '--format=%ct', 'HEAD'], dir)).split('\n')) {
    const i = Math.floor((Number(ct) - start) / (7 * 86400))
    if (ct && i >= 0 && i < 52) weeks[i]!++
  }
  // the versions' hashes (hex only, so never an option): each that names exactly one commit
  const resolved: SoftwareGit['resolved'] = {}
  for (const h of hashes) {
    try {
      const sha = (await git(['rev-parse', '--verify', '--quiet', `${h}^{commit}`], dir)).trim()
      const [full, ct] = (await git(['log', '-1', '--format=%H %ct', sha], dir)).trim().split(' ')
      if (full && ct) resolved[h] = { sha: full, at: Number(ct) }
    } catch {
      // not in this repository: a fork, a local build
    }
  }
  return {
    git: { repo: web, fetchedAt: now, head, commitCount: count, tags, commits, weeks, resolved },
    names: refs.map((l) => cleanName(l.split(SEP)[0]!)),
  }
}

async function pool<T>(items: T[], n: number, fn: (t: T) => Promise<void>) {
  let i = 0
  await Promise.all(
    Array.from({ length: n }, async () => {
      while (i < items.length) await fn(items[i++]!)
    }),
  )
}

const now = Math.floor(Date.now() / 1000)
// one job per repository: a forge URL clones directly; a NIP-34 address (gitworkshop.dev, nostr://) clones from
// the https URLs its announcement lists
/**
 * where to clone from; for a NIP-34 repository also its state event's tags (name → commit), signed by the maintainer,
 * and what the browser needs to read a later state
 */
type Source = { clones: string[]; stateTags?: Record<string, string>; ngit?: NgitSource }
type Job = { web: string; families: Software[]; clones: () => Promise<Source> }
const jobs = new Map<string, Job>()
const relay: { io: RelayIo | null } = { io: null }
const add = (key: string, web: string, s: Software, clones: Job['clones']) => {
  const j = jobs.get(key) ?? { web, families: [], clones }
  j.families.push(s)
  jobs.set(key, j)
}
for (const s of snap.software) {
  const url = familyRepo(s)
  const n = ngitAddress(url)
  if (n && url) {
    add(
      `ngit ${n.pubkey ?? n.nip05} ${n.identifier}`,
      url.replace(/^nostr:\/\//i, 'https://gitworkshop.dev/'),
      s,
      () => ngitClones(n),
    )
    continue
  }
  const a = repoAddress(url)
  if (a) add(a.clone, a.web, s, async () => ({ clones: [a.clone] }))
}

/** A clone URL the build may fetch: https, no credentials, port or query, a public host. */
async function cloneable(u: string): Promise<boolean> {
  try {
    const x = new URL(u)
    return (
      x.protocol === 'https:' &&
      !x.username &&
      !x.password &&
      !x.port &&
      !x.search &&
      (await publicHost(x.hostname))
    )
  } catch {
    return false
  }
}

/** The state event's tags that name a commit in the clone, with its commit time, newest first. */
async function stateTags(dir: string, tags: Record<string, string>): Promise<SoftwareGit['tags']> {
  const out: SoftwareGit['tags'] = []
  for (const [name, sha] of Object.entries(tags)) {
    try {
      const [full, ct] = (await git(['log', '-1', '--format=%H %ct', `${sha}^{commit}`], dir))
        .trim()
        .split(' ')
      if (full && ct) out.push({ name: cleanName(name), sha: full, at: Number(ct) })
    } catch {
      // the clone lacks this commit
    }
  }
  return out.sort((a, b) => b.at - a.at).slice(0, GIT_LIMITS.tags)
}

async function ngitClones(n: NgitAddress): Promise<Source> {
  let pubkey = n.pubkey
  if (!pubkey && n.nip05) {
    const domain = n.nip05.split('@').pop()!
    if (!(await publicHost(domain))) return { clones: [] }
    pubkey = await resolveNip05(n.nip05, { timeoutMs: 8000 })
  }
  if (!pubkey) return { clones: [] }
  relay.io ??= applesauceIo(undefined, 8000)
  const io = relay.io
  const filter = { kinds: [NIP34.announcement, NIP34.state], authors: [pubkey], '#d': [n.identifier] }
  const relays = [...new Set([...n.relays, ...NGIT_RELAYS])]
  const events = (await Promise.all(relays.map((r) => io.req(r, filter, 10_000)))).flatMap((r) => r.events)
  const repo = readNgit(events, pubkey, n.identifier)
  if (!repo) return { clones: [] }
  // visitors' browsers open these, so only relays on public hosts; the usual ones when the repository names none
  const named = [...new Set([...n.relays, ...repo.relays])]
  const open = (
    await Promise.all(named.map(async (r) => ((await publicHost(new URL(r).hostname)) ? [r] : [])))
  ).flat()
  return {
    clones: repo.clone,
    stateTags: repo.tags,
    ngit: {
      pubkey,
      identifier: n.identifier,
      relays: (open.length ? open : NGIT_RELAYS).slice(0, GIT_LIMITS.relays),
      ...(repo.state ? { state: repo.state } : {}),
    },
  }
}

const families: Record<string, SoftwareGit> = {}
let ok = 0
let kept = 0
let failed = 0
await pool([...jobs.values()], 6, async ({ web, families: fams, clones }) => {
  try {
    let read_: SoftwareGit | null = null
    let last: unknown = new Error('no clone URL')
    const src = await clones()
    for (const clone of src.clones) {
      try {
        if (!(await cloneable(clone))) throw new Error(`not cloneable: ${clone}`)
        const dir = await sync(clone)
        const hashes = versionHashes(fams.flatMap((f) => Object.keys(f.versions)))
        const { git: g, names } = await read(dir, web, hashes, now)
        // a NIP-34 repository's releases are the tags its maintainer's state event lists, dated from the clone
        const listed = Object.keys(src.stateTags ?? {})
        if (src.stateTags && listed.length) g.tags = await stateTags(dir, src.stateTags)
        if (src.ngit) {
          const shown = new Set(g.tags.map((t) => t.name))
          const rest = new Set(
            (listed.length ? listed.map(cleanName) : names).filter((t) => t && !shown.has(t)),
          )
          g.ngit = {
            ...src.ngit,
            ...(rest.size ? { known: [...rest].slice(0, GIT_LIMITS.known) } : {}),
          }
        }
        read_ = softwareGitSchema.parse(g)
        break
      } catch (e) {
        last = e
      }
    }
    if (!read_) throw last
    for (const f of fams) families[f.family] = read_
    ok++
  } catch (e) {
    // keep an earlier build's read of this repository, if any
    let any = false
    for (const f of fams) {
      const prev = previous.families[f.family]
      if (prev && prev.repo === web) {
        families[f.family] = prev
        any = true
      }
    }
    if (any) kept++
    else failed++
    if (process.env.NW_SOFTWARE_GIT_DEBUG) console.log(`software-git: ${web}: ${(e as Error).message}`)
  }
})
relay.io?.close()

writeFileSync(outPath, JSON.stringify({ v: 1, families }))
console.log(
  `software-git: ${Object.keys(families).length} families · ${ok} repos read · ${kept} kept from before · ${failed} unreadable`,
)
