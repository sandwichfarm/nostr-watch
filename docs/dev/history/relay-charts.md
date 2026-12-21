---
title: relay-charts
description: Turn relay history from relay-chronicle into Chart.js, ECharts or Recharts configs with @nostrwatch/relay-charts.
---

# relay-charts

`relay-charts` takes the series that [relay-chronicle](./relay-chronicle.md) produces and returns a config for your charting library. It doesn't fetch data and doesn't need a DOM until you mount the chart.

```ts
import { generateRttSeries } from '@nostrwatch/relay-chronicle'
import { createChartJsAdapter } from '@nostrwatch/relay-charts/chartjs'

// storage: the kind 1066 reader from the relay-chronicle page (Node 22 or later)
const since = Math.floor(Date.now() / 1000) - 86400
const points = await generateRttSeries({ storage, relay: 'wss://nos.lol/', since })

const config = createChartJsAdapter().createTimeSeriesChart(points, { title: 'nos.lol open RTT', theme: 'dark' })
console.log(points.length, config.type, config.data.datasets[0].data.slice(0, 2))
// 23 line [ 454, 91 ]
```

```bash
npm install @nostrwatch/relay-charts@0.1.0 @nostrwatch/relay-chronicle@1.0.0 chart.js@4
```

0.1.0 is the version on npm, on JSR and in the repository.

## Adapters

Import the adapter for your library from its own path, so only that one is bundled:

| Path | Factory | Peer dependency |
| --- | --- | --- |
| `@nostrwatch/relay-charts/chartjs` | `createChartJsAdapter()` | `chart.js` 4 |
| `@nostrwatch/relay-charts/echarts` | `createEChartsAdapter()` | `echarts` 5 |
| `@nostrwatch/relay-charts/recharts` | `createRechartsAdapter()` | `recharts` 2 |

Each adapter has the same methods:

| Method | Input |
| --- | --- |
| `createTimeSeriesChart(points, options?)` | Numeric points over time, such as latency |
| `createTimelineChart(periods, options?)` | Online and offline periods, from `uptimeHistory` |
| `createStateChart(changes, options?)` | Field changes, from `changeHistory` |
| `createDeltaBlotterChart(points, options?)` | Change events plotted over time. Chart.js only. |
| `createChart(chartData, options?)` | Generic chart data |
| `initialize(container, config)` | Mounts the chart in a DOM element |
| `update(instance, chartData, options?)`, `destroy(instance)` | Updates or removes a mounted chart |

`options` includes `title` and `theme`.

## Helpers

The main entry exports data helpers that don't depend on a charting library: `extractRttTimeSeries`, `transformUptimeHistory`, `transformStateChanges`, `transformChangeHistory`, `aggregateTimeSeries`, `filterByTimeRange`, `calculateUptimePercentage` and `formatTimestamp`.
