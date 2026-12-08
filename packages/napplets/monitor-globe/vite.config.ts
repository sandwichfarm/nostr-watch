// The napplet's domains; its name, title and description are in .napplet/config.yaml.
// Globes: storage (selected monitor, controls), intent (open, links to relay) and outbox (the data) are required.
import { napplet } from '../kit/vite.ts';

export default napplet(import.meta.dirname, { requires: ['storage', 'intent', 'outbox'], optional: ['theme', 'config'] });
