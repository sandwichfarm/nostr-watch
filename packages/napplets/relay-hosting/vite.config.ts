// The napplet's domains; its name, title and description are in .napplet/config.yaml.
// outbox: the NIP-66 reads it can't run without. theme, storage (the grouping
// and network it was left on) and intent (cells open relay-list) are optional.
import { napplet } from '../kit/vite.ts';

export default napplet(import.meta.dirname, { requires: ['outbox'], optional: ['theme', 'storage', 'intent'] });
