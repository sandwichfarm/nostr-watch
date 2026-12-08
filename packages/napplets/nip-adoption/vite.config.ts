// The napplet's domains; its name, title and description are in .napplet/config.yaml.
// outbox: the NIP-66 reports. theme: the shell's colours. storage: network and mode.
// intent: a bar opens relay-list?nip=.
import { napplet } from '../kit/vite.ts';

export default napplet(import.meta.dirname, { requires: ['outbox'], optional: ['theme', 'storage', 'intent'] });
