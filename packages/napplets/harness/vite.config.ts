// Serves the test shell (shell.html) and each built napplet beside it:
//   /napplets/<name>/index.html     <name>/dist/index.html, the artifact
//   /napplets/<name>/manifest.json  <name>/dist/.nip5a-manifest.json
// The template is served like any napplet: it is the harness's own.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { defineConfig } from 'vite';

const napplets = join(import.meta.dirname, '..');

export default defineConfig({
  root: import.meta.dirname,
  server: { host: '127.0.0.1', port: Number(process.env.HARNESS_PORT ?? 5194), strictPort: true, fs: { allow: [napplets] } },
  plugins: [
    {
      name: 'built-napplets',
      configureServer(server) {
        server.middlewares.use((request, response, next) => {
          const found = request.url?.match(/^\/napplets\/([a-z0-9-]+)\/(index\.html|manifest\.json)$/);
          if (!found) return next();
          const [, name, file] = found;
          const path = join(napplets, name, 'dist', file === 'index.html' ? 'index.html' : '.nip5a-manifest.json');
          if (!existsSync(path)) {
            response.statusCode = 404;
            return response.end(`${name} is not built: pnpm build`);
          }
          response.setHeader('content-type', file === 'index.html' ? 'text/plain; charset=utf-8' : 'application/json');
          response.setHeader('cache-control', 'no-store');
          response.end(readFileSync(path));
        });
      },
    },
  ],
});
