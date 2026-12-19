import { defineConfig } from './src/config/schema.ts'

// Build parameters. Any leaf can be overridden with NW_<PATH> (segments joined by "__"),
// e.g. NW_SOURCES__ENABLED=nip66 or NW_SOURCES__DEFAULT_ORDER=nip66,rest.
// NW_PROFILE=local|production applies a preset first (see src/config/profiles.ts).
export default defineConfig({})
