// The template: the shared look and theme, and one read through the shell
// (NAP-OUTBOX): how many relays the monitors report.

import { boot } from '../kit/app.ts';
import { loadObservations, NoOutbox } from '../kit/data.ts';
import { foldRelays } from '../kit/nip66.ts';
import { tile } from '../kit/charts.ts';

const app = await boot({ toolbar: false });
try {
  const { items } = await loadObservations();
  app.body.prepend(tile('relays reported', String(foldRelays(items).length), undefined, 'relays'));
} catch (error) {
  app.status(error instanceof NoOutbox ? error.message : `Could not read monitor data: ${String(error)}`, 'error');
}
app.ready();
