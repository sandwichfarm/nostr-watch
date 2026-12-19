#!/usr/bin/env node
// A deliberately dumb static file server for tests: maps URL paths to files in a folder,
// serves index.html for directories and 404.html for misses. No rewrites, no rendering.
// Loopback only.
import { createServer } from 'node:http'
import { createReadStream, existsSync, statSync } from 'node:fs'
import { extname, join, normalize, resolve } from 'node:path'

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.json': 'application/json',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
  '.webmanifest': 'application/manifest+json',
}

export function resolveFile(rootDir, urlPath) {
  const clean = normalize(decodeURIComponent(urlPath.split('?')[0])).replace(/^(\.\.[/\\])+/, '')
  let file = join(rootDir, clean)
  if (!file.startsWith(rootDir)) return null
  if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html')
  return existsSync(file) ? file : null
}

export function staticHandler(directory) {
  const root = resolve(directory)
  return (req, res) => {
    const file = resolveFile(root, req.url ?? '/')
    const target = file ?? join(root, '404.html')
    res.writeHead(file ? 200 : 404, { 'content-type': TYPES[extname(target)] ?? 'application/octet-stream' })
    if (existsSync(target)) createReadStream(target).pipe(res)
    else res.end('not found')
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const root = resolve(process.argv[2] ?? 'dist')
  const port = Number(process.argv[3] ?? 4322)
  createServer(staticHandler(root)).listen(port, '127.0.0.1', () =>
    console.log(`static: http://127.0.0.1:${port}/ -> ${root}`),
  )
}
