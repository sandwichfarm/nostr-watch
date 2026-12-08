// monitor-consensus: reads NIP-66 through outbox; theme, storage (prefs) and intent (links, open) are optional.
import { napplet } from '../kit/vite.ts';

export default napplet(import.meta.dirname, { requires: ['outbox'], optional: ['theme', 'storage', 'intent'] });
