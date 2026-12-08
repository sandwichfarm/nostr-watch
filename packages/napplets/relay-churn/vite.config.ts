// The napplet's domains; its name, title and description are in .napplet/config.yaml.
// outbox is the data; storage keeps the window and mode; intent links to `relay`.
import { napplet } from '../kit/vite.ts';

export default napplet(import.meta.dirname, { requires: ['outbox'], optional: ['theme', 'storage', 'intent'] });
