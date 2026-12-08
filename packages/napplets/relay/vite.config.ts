// The napplet's domains; its name, title and description are in .napplet/config.yaml.
// outbox: the monitor data. theme: the shell's colours. storage: the last relay
// shown. intent: to receive its own `napplet:relay/open?url=` (it links nowhere).
import { napplet } from '../kit/vite.ts';

export default napplet(import.meta.dirname, { requires: ['outbox'], optional: ['theme', 'storage', 'intent'] });
