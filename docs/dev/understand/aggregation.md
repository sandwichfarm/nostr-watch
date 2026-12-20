---
title: How rstate combines reports
description: The rules rstate uses to turn many monitors' reports into one state per relay, from the source in apps/rstate/src.
---

# How rstate combines reports

Several monitors report on the same relay, and they don't always agree. [rstate](../run/rstate.md) settles each field with a rule suited to its type: a majority vote, a share of monitors, or a median that ignores outliers. This page follows the code in `apps/rstate/src/core`.

| Field | Rule | Setting |
| --- | --- | --- |
| Network, software family | Weighted majority. A tie goes to the most recent report. | — |
| Latency: open, read, write, info | Weighted median, with outliers flagged | `madScale` 3.0 |
| Supported NIPs | Kept if enough monitors list it | `labelQuorum` 0.3 |
| Requirements, such as auth or payment | Weighted yes-or-no vote | `quorum` 0.5 |
| Info document (NIP-11) | The identical document reported most often. A tie goes to the most recent. | — |
| Online, offline, dead | Time since the latest successful connection | Monitor frequencies |

## Which reports count

- **One report per monitor per relay.** rstate keeps each monitor's latest kind 30166 report for a relay. A newer one from the same monitor replaces it. A monitor that checks often can't outvote one that checks rarely.
- **A lookback window.** Every 5 minutes rstate drops reports older than three times the slowest monitor's `frequency`, with a floor of one hour. Before any monitor has announced itself, the window is 24 hours.
- **Recomputed every 30 seconds** from whatever reports are left.

## Monitor weights

Each monitor gets a weight between 0.1 and 1.0 from its reliability score:

```text
reliability = 0.4 × timeliness + 0.5 × consistency + 0.1 × (1 − error rate)
weight      = max(0.1, reliability)
```

- **Timeliness** is the share of gaps between the monitor's consecutive reports, across all the relays it checks, that are no longer than 1.5 times its announced frequency.
- **Consistency** measures how often its values, such as network, agree with the combined state. Older reports count less, with a one-week half-life.
- **Error rate** is the share of its reports with no open, read or write latency.

A monitor needs 10 reports before it's scored. Until then, and for any monitor without a score, the weight is 1.0.

## Majority vote and quorum

For a yes-or-no value, such as whether a relay requires payment, rstate adds up the weights of the monitors that said yes and divides by the total weight of monitors that reported the value. The result is `support`. The value is `true` if `support` is at least `quorum`, 0.5 by default, so an even split comes out `true`.

For network and software family, the value with the highest total weight wins.

## NIP lists and `labelQuorum`

A NIP appears in the combined list if the monitors that list it hold at least `labelQuorum` of the total weight, 0.3 by default. The total counts only monitors whose report included a NIP list. The `support` map keeps each NIP's share, including the ones that fell short.

## Latency, median and outliers

For each latency, rstate takes the weighted median: it sorts the values, adds up weights from the fastest, and picks the first value where the running total reaches half the total weight.

Then it measures spread with the median absolute deviation (MAD): the median distance of each value from that median. A value further than `madScale × MAD` from the median, 3 × MAD by default, is an outlier.

The published value is the median of all reports, outliers included. Outliers only drop out of `sampleSize`, `contributingAuthors` and `support`, which is the share of reports that weren't outliers. A median already resists a few extreme values, so the outlier count mainly tells you how much monitors disagree.

## Online, offline and dead

| State | rstate's rule |
| --- | --- |
| Online | A report with an open latency arrived within the slowest monitor's `frequency` |
| Offline | Not online, but some report arrived within 7 days |
| Dead | No report for 7 days |

In practice a relay rarely reaches "dead". rstate rebuilds its relay list from the reports it still holds, and it evicts reports after three times the slowest monitor's frequency. With a slowest frequency of one day, a relay with no reports for three days drops out of rstate entirely, before the 7-day mark.

With no monitors known, the online window is one hour. The REST API's online-relays query accepts `onlineWindowSeconds`, at least 60.

The nostr.watch site uses a different rule. It applies each selected monitor's own frequency × 1.1, and calls a relay dead after 30 days offline. See [Check that a report is fresh](../data/freshness.md).

## Change the settings

```yaml
aggregation:
  quorum: 0.5
  labelQuorum: 0.3
  madScale: 3.0
```

Or set `AGG_QUORUM`, `AGG_LABEL_QUORUM` and `AGG_MAD_SCALE`. Raise `labelQuorum` to list only NIPs most monitors agree on. Lower `madScale` to flag more latencies as outliers.

**Read the specification:** [Combining reports from several monitors](https://docs.nostr.watch/protocol/concepts/combining-reports).
