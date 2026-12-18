// The napplet's domains; its name, title and description are in .napplet/config.yaml.
// outbox (the data) and storage (the selected monitor) are required; intent (open a relay),
// theme, relay (monitor profiles), common and config (NAP-CONFIG: the layer and the chrome) are optional.
import { napplet } from '../kit/vite.ts';

export default napplet(import.meta.dirname, { requires: ['outbox', 'storage'], optional: ['theme', 'intent', 'relay', 'common', 'config'] });
