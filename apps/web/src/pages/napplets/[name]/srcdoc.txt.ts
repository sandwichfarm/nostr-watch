// The napplet's prepared srcdoc (Kehto prelude + bundle), served as text for the slot shell to load.
// It is built from the same bytes the shell CSP hashes (src/napplets/srcdoc-build.ts).
import type { APIRoute, GetStaticPaths } from 'astro'
import { preparedNapplets, type PreparedNapplet } from '../../../napplets/srcdoc-build.ts'

export const getStaticPaths = (() =>
  preparedNapplets().map((p) => ({ params: { name: p.name }, props: { p } }))) satisfies GetStaticPaths

export const GET: APIRoute = ({ props }) =>
  new Response((props as { p: PreparedNapplet }).p.srcdoc, {
    headers: { 'content-type': 'text/plain; charset=utf-8' },
  })
