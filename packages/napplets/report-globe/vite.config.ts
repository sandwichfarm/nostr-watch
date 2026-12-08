// The napplet's domains; its name, title and description are in .napplet/config.yaml.
// Globes: the reports (outbox), the remembered selection and controls
// (storage) and the incoming monitor lists (intent) are required; the shell's
// theme and settings (config) are used when given.
// relay (monitor profiles from the user's indexer relays), resource (their photos)
// and config (the indexer list in the shell's settings) are optional.
import { napplet } from '../kit/vite.ts';

export default napplet(import.meta.dirname, { requires: ['storage', 'intent', 'outbox'], optional: ['theme', 'config', 'relay', 'common', 'resource'] });
