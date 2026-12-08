// The napplet's domains; its name, title and description are in .napplet/config.yaml.
// It reads through outbox and can't run without it; links (intent), the
// remembered network (storage) and the shell's colours (theme) are optional.
import { napplet } from '../kit/vite.ts';

export default napplet(import.meta.dirname, { requires: ['outbox'], optional: ['theme', 'storage', 'intent'] });
