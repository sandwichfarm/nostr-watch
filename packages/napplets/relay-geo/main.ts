// Relays grouped by the country they are hosted in (the 30166 `countryCode`
// label; its `countryName` is shown), with the most common provider.
// A row opens relay-list?country=<code>.

import { topColumn, groupBy } from '../kit/groupby.ts';

await groupBy({
  name: 'relay-geo',
  label: 'country',
  noun: 'countries',
  keyOf: (relay) => relay.latest.countryCode,
  labelOf: (group) => {
    const named = group.relays.find((relay) => relay.latest.country)?.latest.country;
    return named ? `${group.key} · ${named}` : group.key;
  },
  linkParam: 'country',
  extra: [topColumn('isp', 'top isp', (relay) => relay.latest.isp, 220)],
});
