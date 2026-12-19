import type { APIRoute, GetStaticPaths } from 'astro'
import { getSnapshot } from '../data/snapshot.ts'
import { config } from '../config/index.ts'
import { agentPages } from '../agents/pages.ts'
import { toJson } from '../agents/json.ts'

/** Build-time static file route: emits index.md and data.json next to every HTML page. Never served by code. */
export const getStaticPaths: GetStaticPaths = () =>
  agentPages(getSnapshot(), config.snapshot.maxRelayPages).flatMap((p) => {
    const base = p.path.slice(1)
    return [
      { params: { twin: `${base}index.md` }, props: { kind: 'md', page: p } },
      { params: { twin: `${base}data.json` }, props: { kind: 'json', page: p } },
    ]
  })

export const GET: APIRoute = ({ props }) => {
  const { kind, page } = props as { kind: 'md' | 'json'; page: ReturnType<typeof agentPages>[number] }
  return kind === 'md'
    ? new Response(page.md(), { headers: { 'content-type': 'text/markdown; charset=utf-8' } })
    : new Response(toJson(page.json()), { headers: { 'content-type': 'application/json' } })
}
