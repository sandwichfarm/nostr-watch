// Relays grouped by the software they run (NIP-11 `software`, via the 30166 `s`
// tag). A row opens relay-list?software=<name>.

import { topColumn, groupBy } from '../kit/groupby.ts';
import { softwareName } from '../kit/nip66.ts';

/** A version worth counting: not the `n/a` / `unknown` some relays serve. */
const version = (value: string | null): string | null => (value && !/^(n\/?a|unknown|none|-)$/i.test(value.trim()) ? value.trim() : null);

await groupBy({
  name: 'relay-software',
  label: 'software',
  noun: 'software',
  keyOf: (relay) => softwareName(relay.latest.software),
  linkParam: 'software',
  extra: [
    topColumn('version', 'top version', (relay) => version(relay.latest.version), 130),
    topColumn('country', 'top country', (relay) => relay.latest.country ?? relay.latest.countryCode, 190),
  ],
});
