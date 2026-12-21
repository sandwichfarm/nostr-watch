import { z } from 'zod'
import { TAG_NAME_MAX } from '../domain/software-git.ts'

// The software git file (scripts/software-git.ts → .cache/software-git.json): per family, what its repository
// held when the build read it. Repository content is untrusted: names and subjects are capped here and escaped
// where they render; author emails are never read.

export const SOFTWARE_GIT_FILE = 'software-git.json'
export const GIT_LIMITS = {
  /** tags and commits kept per family */
  tags: 60,
  commits: 30,
  /** characters kept of a tag name, an author name, a commit subject */
  name: TAG_NAME_MAX,
  author: 60,
  subject: 160,
  /** relays kept of a repository on nostr, and names of its tags that `tags` leaves out */
  relays: 8,
  known: 1000,
  /** per clone or fetch */
  timeoutMs: 90_000,
  /** a repository bigger than this on disk (treeless) is dropped */
  bytes: 200 * 1024 * 1024,
} as const

const sha = z.string().regex(/^[0-9a-f]{40}$/)
const at = z.number().int().nonnegative()
const ref = z.object({ sha, at }).strict()
const tag = ref.extend({ name: z.string().min(1).max(GIT_LIMITS.name) }).strict()
const commit = ref
  .extend({ author: z.string().max(GIT_LIMITS.author), subject: z.string().max(GIT_LIMITS.subject) })
  .strict()

// what the browser reads a repository on nostr by; optional, so a file written before it still parses
const ngit = z
  .object({
    pubkey: z.string().regex(/^[0-9a-f]{64}$/),
    identifier: z.string().min(1).max(100),
    relays: z
      .array(z.string().regex(/^wss:\/\/[^\s/]+$/i))
      .min(1)
      .max(GIT_LIMITS.relays),
    state: z
      .object({ id: z.string().regex(/^[0-9a-f]{64}$/), created_at: at })
      .strict()
      .optional(),
    known: z.array(z.string().min(1).max(GIT_LIMITS.name)).max(GIT_LIMITS.known).optional(),
  })
  .strict()

export const softwareGitSchema = z
  .object({
    repo: z.string().regex(/^https:\/\/[^\s"'<>]+$/),
    fetchedAt: at,
    head: commit,
    commitCount: z.number().int().nonnegative(),
    tags: z.array(tag).max(GIT_LIMITS.tags),
    commits: z.array(commit).max(GIT_LIMITS.commits),
    weeks: z.array(z.number().int().nonnegative()).length(52),
    resolved: z.record(z.string().regex(/^[0-9a-f]{7,40}$/), ref),
    ngit: ngit.optional(),
  })
  .strict()

export const softwareGitFileSchema = z
  .object({ v: z.literal(1), families: z.record(z.string(), softwareGitSchema) })
  .strict()

export type SoftwareGitFile = z.infer<typeof softwareGitFileSchema>

/**
 * The file's families that parse. A family that fails validation is dropped, not the file: one odd repository
 * never hides the others. Anything unreadable is an empty file.
 */
export function readSoftwareGit(raw: unknown): SoftwareGitFile {
  const empty: SoftwareGitFile = { v: 1, families: {} }
  if (!raw || typeof raw !== 'object' || (raw as { v?: unknown }).v !== 1) return empty
  const fams = (raw as { families?: unknown }).families
  if (!fams || typeof fams !== 'object') return empty
  for (const [family, g] of Object.entries(fams)) {
    const p = softwareGitSchema.safeParse(g)
    if (p.success) empty.families[family] = p.data
  }
  return empty
}
