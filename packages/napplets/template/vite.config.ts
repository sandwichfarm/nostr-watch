// The template's domains; its name, title and description are in napplet.yaml.
import { napplet } from '../kit/vite.ts';

export default napplet(import.meta.dirname, { requires: ['outbox'], optional: ['theme'] });
