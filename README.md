<div align="center">

![UptimePulse logo](docs/logo.svg)

</div>

# UptimePulse — API uptime monitoring dashboard

[![CI](https://github.com/rehan474/uptimepulse/actions/workflows/ci.yml/badge.svg)](https://github.com/rehan474/uptimepulse/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

A dark, command-centre style dashboard for API reliability: service status,
latency percentiles, incidents, SLO error budget and a live check feed —
zero dependencies, pure tested engine, runs from any static host.

![UptimePulse dashboard preview](docs/preview.svg)

> **Honest demo data:** every service, incident and metric here is
> **synthetic data generated in your browser from a fixed seed**. The
> services are fictional and nothing is actually being monitored. The
> live feed is simulated and labelled as such in the UI.

**Live demo:** https://rehan474.github.io/uptimepulse/

## Features

- **KPI cards** — overall uptime, latency p50/p95, active incidents,
  checks/min, with sparklines, count-up animation and deltas vs the
  previous equal period
- **24h / 7d / 30d range switcher** — hourly buckets for 24h, daily beyond
- **Service status grid** — 10 fictional API services with
  operational/degraded/down badges and 90-day uptime bars (hover any bar
  for that day's uptime)
- **Service detail** — click a card for a detail panel and to filter the
  latency chart to that service
- **Latency chart** — p50 vs p95 SVG lines with area fill and hover values
- **Error-rate chart** — failing-check percentage over the selected range
- **Incident timeline** — ongoing + resolved incidents with severity,
  duration and MTTR
- **SLO error-budget ring** — remaining budget against a 99.9% target
- **Region latency panel** and **status-code mix** (2xx/3xx/4xx/5xx)
- **Simulated live check feed** — pause/resume, clearly labelled simulated
- **Search & filter** — `/` focuses service search, `Escape` clears it,
  plus a status filter
- **Accent themes** — teal / violet / amber, persisted in `localStorage`
- **Markdown report export** — one-click status/incident report
- **Status-page share / embed** — one-click copy of an iframe embed snippet with the current overall status and uptime summary
- **Needs-attention panel** — worst-status services first (down, then degraded), with range uptime, estimated downtime and p95
- `prefers-reduced-motion` respected; responsive down to mobile

## How the numbers work

All computation lives in `src/engine.js` as pure functions (no DOM, no
network), so every figure is unit-tested:

- **Dataset** — a seeded mulberry32 PRNG generates 90 days of daily stats
  per service (p50, p95, error rate, uptime, check volume) plus 72 hours
  of hourly aggregates. Same seed → same dataset, every load.
- **Status grading** — `gradeStatus(errorRate, p95)`: *down* at ≥5% errors
  or p95 ≥ 2000 ms, *degraded* at ≥1% errors or p95 ≥ 600 ms, otherwise
  *operational*.
- **Overall uptime / latency** — check-volume-weighted averages across
  services for the selected range; deltas compare against the previous
  equal-length period.
- **SLO error budget** — allowed downtime is `100 − 99.9 = 0.1%`; the ring
  shows what fraction of that budget remains unused in the window.
- **MTTR** — mean resolution time across resolved incidents.
- **Percentiles** — nearest-rank method (`percentile(values, p)`).

To plug in a real monitoring source, replace `generateDataset()` with an
adapter returning the same shape (`services`, `daily`, `hourly`,
`incidents`, `regions`, `statusCodes`) — KPIs, charts and the report work
unchanged. Keep API keys behind a proxy; never ship them to the browser.

## Architecture

```
index.html          layout: sidebar, KPIs, panels, feed
styles.css          dark theme, accent variables, grid/glow background
app.js              rendering + interactions (imports the engine)
src/engine.js       pure analytics: dataset, KPIs, SLO, incidents, report
tests/engine.test.js  19 unit tests (node:test)
docs/preview.svg    dashboard preview artwork
```

## Run it

```bash
npm start     # python3 -m http.server 5175 → http://localhost:5175
npm test      # node --test
```

No build step and no dependencies — any static host works.

## Author

**Mohammad Rehan** — full-stack developer (TypeScript, Vue/Nuxt, Next.js).
[GitHub](https://github.com/rehan474) · [LinkedIn](https://www.linkedin.com/in/mdrehan474)

Part of the Pulse flagship family with
[RepoPulse](https://github.com/rehan474/repopulse) and
[SalesPulse](https://github.com/rehan474/salespulse).

MIT licensed — see [LICENSE](LICENSE).
