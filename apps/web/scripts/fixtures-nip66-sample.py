"""Derive fixtures/nip66.sample.json from a raw NIP-66 dump (deterministic, <= 2 MB).
Keeps every 10166 and kind 0, plus for each relay (ranked by monitor count, then URL) the newest 30166 per monitor.
NIP-11 content is kept only on each relay's newest report (the one aggregation reads); signatures are kept verbatim
on every event whose content is unchanged, and the stripped ones are marked with sig '' (never verified at build time).
Usage: python3 -I scripts/fixtures-nip66-sample.py <raw.json> fixtures/nip66.sample.json"""
import json, sys, collections
raw, dest = sys.argv[1], sys.argv[2]
d = json.load(open(raw))
evs = d['events']
k0 = [e for e in evs if e['kind'] == 0]
k10 = [e for e in evs if e['kind'] == 10166]
by = collections.defaultdict(list)
for e in evs:
    if e['kind'] != 30166: continue
    dt = [t[1] for t in e['tags'] if t[0] == 'd']
    if dt: by[dt[0]].append(e)
urls = sorted(by, key=lambda u: (-len({e['pubkey'] for e in by[u]}), u))
keep, size, nrel = [], 0, 0
for u in urls:
    es = sorted(by[u], key=lambda e: (-e['created_at'], e['id']))
    seen, sel = set(), []
    for i, e in enumerate(es):
        if e['pubkey'] in seen: continue
        seen.add(e['pubkey'])
        sel.append(e if not sel else dict(e, content='', sig=''))
    s = len(json.dumps(sel, separators=(',', ':')))
    if nrel >= 220 or size + s > 1_850_000: break
    size += s; keep += sel; nrel += 1
events = sorted(k10 + k0 + keep, key=lambda e: (e['kind'], -e['created_at'], e['id']))
json.dump({'recordedAt': d['fetchedAt'], 'source': 'public NIP-66 relays', 'relays': d['sources']['nip66'],
           'indexers': d['sources']['profiles'], 'events': events}, open(dest, 'w'), separators=(',', ':'))
print(f'{nrel} relays, {len(events)} events, {len(json.dumps(events))} bytes')
