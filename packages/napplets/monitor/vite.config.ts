// monitor: reads through outbox (required); links (intent), the remembered
// monitor (storage) and the shell's colours (theme) are optional.
import { napplet } from '../kit/vite.ts';

export default napplet(import.meta.dirname, { requires: ['outbox'], optional: ['theme', 'storage', 'intent'] });
