// The napplet's domains; its name, title and description are in .napplet/config.yaml.
// Globes: the reports (outbox), the remembered selection and controls
// (storage) and the incoming monitor lists (intent) are required; the shell's
// theme and settings (config) are used when given.
import { napplet } from '../kit/vite.ts';

export default napplet(import.meta.dirname, { requires: ['storage', 'intent', 'outbox'], optional: ['theme', 'config'] });
