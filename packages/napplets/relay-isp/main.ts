// Relays grouped by hosting provider (the 30166 `host.isp` label), with the
// provider's AS. Its open intent may narrow to a country (ISO 3166 code).
// A row opens relay-list?isp=<provider> (and the country, when narrowed).

import { topColumn, groupBy } from '../kit/groupby.ts';

await groupBy({
  name: 'relay-isp',
  label: 'provider',
  noun: 'providers',
  keyOf: (relay) => relay.latest.isp,
  linkParam: 'isp',
  extra: [
    topColumn('as', 'as', (relay) => relay.latest.as, 220),
    topColumn('country', 'top country', (relay) => relay.latest.country ?? relay.latest.countryCode, 190),
  ],
  narrowing: [
    { param: 'country', test: (relay, code) => relay.latest.countryCode === code, normalize: (value) => value.toUpperCase() },
  ],
});
