// monitor: reads through outbox (required); links (intent), the remembered
// monitor (storage) and the shell's colours (theme) are optional.
// relay (monitor profiles from the user's indexer relays), resource (their photos)
// and config (the indexer list in the shell's settings) are optional.
import { napplet } from '../kit/vite.ts';

export default napplet(import.meta.dirname, { requires: ['outbox'], optional: ['theme', 'storage', 'intent', 'config', 'relay', 'common', 'resource'] });
