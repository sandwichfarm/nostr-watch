// The napplet's domains; its name, title and description are in .napplet/config.yaml.
// Globes: storage (selected monitor, controls), intent (open, links to relay) and outbox (the data) are required.
// relay (monitor profiles from the user's indexer relays), resource (their photos)
// and config (the indexer list in the shell's settings) are optional.
import { napplet } from '../kit/vite.ts';

export default napplet(import.meta.dirname, { requires: ['storage', 'intent', 'outbox'], optional: ['theme', 'config', 'relay', 'common', 'resource'] });
