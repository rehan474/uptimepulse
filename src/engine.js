// UptimePulse monitoring analytics engine.
// Pure functions only — no DOM, no network — so every number on the
// dashboard can be unit-tested with `node --test`.
//
// All data produced here is SYNTHETIC demo data generated from a seed.
// It does not monitor any real service.

/** Deterministic PRNG (mulberry32) so the demo dataset is stable. */
export function seededRandom(seed = 42) {
  let a = seed >>> 0;
  return function next() {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const RANGES = { "24h": { buckets: 24, unit: "hour" }, "7d": { buckets: 7, unit: "day" }, "30d": { buckets: 30, unit: "day" } };
export const SLO_TARGET = 99.9; // percent

// Fictional services with a designed health profile so the demo always
// shows a realistic mix: mostly operational, some degraded, one down.
const SERVICE_DEFS = [
  { id: "auth-gateway", name: "Auth Gateway", baseLatency: 84, health: "operational", checksPerMin: 412 },
  { id: "payments-api", name: "Payments API", baseLatency: 146, health: "operational", checksPerMin: 388 },
  { id: "checkout-api", name: "Checkout API", baseLatency: 172, health: "degraded", checksPerMin: 356 },
  { id: "search-api", name: "Search API", baseLatency: 63, health: "operational", checksPerMin: 604 },
  { id: "notifications", name: "Notifications", baseLatency: 118, health: "operational", checksPerMin: 241 },
  { id: "media-cdn", name: "Media CDN", baseLatency: 41, health: "operational", checksPerMin: 892 },
  { id: "orders-api", name: "Orders API", baseLatency: 154, health: "down", checksPerMin: 297 },
  { id: "identity-sso", name: "Identity SSO", baseLatency: 97, health: "operational", checksPerMin: 188 },
  { id: "webhooks-relay", name: "Webhooks Relay", baseLatency: 129, health: "degraded", checksPerMin: 264 },
  { id: "analytics-ingest", name: "Analytics Ingest", baseLatency: 58, health: "operational", checksPerMin: 733 },
];

export const REGIONS = ["US East", "EU West", "AP South", "AP Southeast", "SA East"];

const INCIDENT_DEFS = [
  { serviceId: "orders-api", title: "Elevated 5xx from order writes", severity: "critical", startedHoursAgo: 2.4, durationMin: null },
  { serviceId: "checkout-api", title: "p95 latency above SLO threshold", severity: "major", startedHoursAgo: 6.1, durationMin: null },
  { serviceId: "webhooks-relay", title: "Retry queue backlog growing", severity: "minor", startedHoursAgo: 11.8, durationMin: null },
  { serviceId: "search-api", title: "Index shard rebalance latency spike", severity: "minor", startedHoursAgo: 31, durationMin: 42 },
  { serviceId: "payments-api", title: "Upstream processor timeouts", severity: "major", startedHoursAgo: 58, durationMin: 87 },
  { serviceId: "media-cdn", title: "Cache purge propagation delay", severity: "minor", startedHoursAgo: 96, durationMin: 25 },
  { serviceId: "auth-gateway", title: "Token signing key rotation errors", severity: "major", startedHoursAgo: 150, durationMin: 64 },
  { serviceId: "analytics-ingest", title: "Consumer lag on ingest stream", severity: "minor", startedHoursAgo: 230, durationMin: 51 },
  { serviceId: "identity-sso", title: "SAML metadata fetch failures", severity: "major", startedHoursAgo: 340, durationMin: 118 },
  { serviceId: "checkout-api", title: "Connection pool exhaustion", severity: "critical", startedHoursAgo: 470, durationMin: 143 },
];

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const round2 = (v) => Math.round(v * 100) / 100;

/** Nearest-rank percentile of a numeric array (0–100). */
export function percentile(values, p) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.ceil((p / 100) * sorted.length);
  return sorted[clamp(rank - 1, 0, sorted.length - 1)];
}

export function formatDuration(minutes) {
  if (minutes == null) return "ongoing";
  if (minutes < 60) return `${Math.round(minutes)}m`;
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  return m ? `${h}h ${m}m` : `${h}h`;
}

/** Status grade from error rate (%) and p95 latency (ms). */
export function gradeStatus(errorRatePct, p95Ms) {
  if (errorRatePct >= 5 || p95Ms >= 2000) return "down";
  if (errorRatePct >= 1 || p95Ms >= 600) return "degraded";
  return "operational";
}

/**
 * Generate a realistic, seeded synthetic monitoring dataset:
 * 10 fictional services × 90 days of daily stats, 72 hours of hourly
 * global series, incidents, regions and status-code mix.
 */
export function generateDataset({ seed = 42, days = 90 } = {}) {
  const rand = seededRandom(seed);
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const services = SERVICE_DEFS.map((def) => {
    const daily = [];
    for (let d = days - 1; d >= 0; d--) {
      const date = new Date(today.getTime() - d * 86400000);
      const wave = 1 + 0.18 * Math.sin((days - d) / 6 + def.baseLatency);
      const incidentDay = rand() < 0.028;
      const p50 = Math.round(def.baseLatency * wave * (0.88 + rand() * 0.24) * (incidentDay ? 1.9 : 1));
      const p95 = Math.round(p50 * (1.7 + rand() * 0.9) * (incidentDay ? 1.8 : 1));
      const errorRate = round2(incidentDay ? 1.5 + rand() * 6 : 0.02 + rand() * 0.35);
      const uptime = round2(clamp(100 - errorRate * (0.2 + rand() * 0.14), 90, 100));
      daily.push({ date: date.toISOString().slice(0, 10), p50, p95, errorRate, uptime, checks: def.checksPerMin * 1440 });
    }
    // Current snapshot reflects the designed health profile.
    const current = def.health === "down"
      ? { p50: Math.round(def.baseLatency * 4.6), p95: 2480, errorRate: 18.4 }
      : def.health === "degraded"
        ? { p50: Math.round(def.baseLatency * 1.9), p95: 812, errorRate: 2.3 }
        : { p50: Math.round(def.baseLatency * (0.92 + rand() * 0.16)), p95: Math.round(def.baseLatency * 2.1), errorRate: round2(0.03 + rand() * 0.25) };
    const uptime90 = round2(daily.reduce((s, x) => s + x.uptime, 0) / daily.length);
    return { ...def, daily, current, status: gradeStatus(current.errorRate, current.p95), uptime90 };
  });

  // Global daily series = check-weighted aggregate across services.
  const daily = [];
  for (let i = 0; i < days; i++) {
    const totalChecks = services.reduce((s, svc) => s + svc.daily[i].checks, 0);
    const w = (key) => services.reduce((s, svc) => s + svc.daily[i][key] * svc.daily[i].checks, 0) / totalChecks;
    daily.push({
      date: services[0].daily[i].date,
      p50: Math.round(w("p50")), p95: Math.round(w("p95")),
      errorRate: round2(w("errorRate")), uptime: round2(w("uptime")), checks: totalChecks,
    });
  }

  // Hourly series for the last 72 hours (24h view slices the tail).
  const hourly = [];
  for (let h = 71; h >= 0; h--) {
    const t = new Date(Date.now() - h * 3600000);
    const diurnal = 1 + 0.22 * Math.sin((t.getHours() - 9) / 24 * Math.PI * 2);
    const recentIncident = h <= 3; // orders-api outage is ongoing
    const p50 = Math.round(104 * diurnal * (0.9 + rand() * 0.2) * (recentIncident ? 1.55 : 1));
    hourly.push({
      time: t.toISOString(), hour: t.getHours(), p50,
      p95: Math.round(p50 * (2 + rand() * 0.8) * (recentIncident ? 1.7 : 1)),
      errorRate: round2(recentIncident ? 2.6 + rand() * 1.8 : 0.08 + rand() * 0.4),
      uptime: round2(recentIncident ? 96.4 + rand() : 99.7 + rand() * 0.3),
      checks: Math.round(4375 * 60 * diurnal),
    });
  }

  const incidents = INCIDENT_DEFS.map((inc, i) => ({
    id: `INC-${1042 - i}`,
    ...inc,
    serviceName: SERVICE_DEFS.find((s) => s.id === inc.serviceId).name,
    status: inc.durationMin == null ? "ongoing" : "resolved",
    startedAt: new Date(Date.now() - inc.startedHoursAgo * 3600000).toISOString(),
  }));

  const regions = REGIONS.map((region, i) => ({
    region,
    latencyMs: Math.round([92, 118, 164, 187, 231][i] * (0.94 + rand() * 0.12)),
    share: [38, 27, 16, 12, 7][i],
    uptime: round2(99.95 - i * 0.06 - rand() * 0.05),
  }));

  const statusCodes = [
    { code: "2xx", share: 96.8 }, { code: "3xx", share: 1.4 },
    { code: "4xx", share: 1.1 }, { code: "5xx", share: 0.7 },
  ];

  return { seed, days, services, daily, hourly, incidents, regions, statusCodes, generatedAt: new Date().toISOString() };
}

function sliceForRange(data, range) {
  if (range === "24h") return { current: data.hourly.slice(-24), previous: data.hourly.slice(-48, -24) };
  const n = RANGES[range]?.buckets ?? 7;
  return { current: data.daily.slice(-n), previous: data.daily.slice(-2 * n, -n) };
}

const avg = (rows, key) => rows.length ? rows.reduce((s, r) => s + r[key], 0) / rows.length : 0;

/** Headline KPIs for a range, with deltas vs the previous equal period. */
export function computeKpis(data, range = "7d") {
  const { current, previous } = sliceForRange(data, range);
  const uptime = round2(avg(current, "uptime"));
  const p50 = Math.round(avg(current, "p50"));
  const p95 = Math.round(avg(current, "p95"));
  const errorRate = round2(avg(current, "errorRate"));
  const checksPerMin = data.services.reduce((s, svc) => s + svc.checksPerMin, 0);
  const activeIncidents = data.incidents.filter((i) => i.status === "ongoing").length;
  // Error budget: allowed downtime at SLO target vs actual, as % remaining.
  const allowedDown = 100 - SLO_TARGET;
  const actualDown = Math.max(0, 100 - uptime);
  const errorBudgetRemaining = round2(clamp(100 - (actualDown / allowedDown) * 100, 0, 100));
  return {
    range, uptime, p50, p95, errorRate, checksPerMin, activeIncidents,
    sloTarget: SLO_TARGET, errorBudgetRemaining,
    deltas: {
      uptime: round2(uptime - avg(previous, "uptime")),
      p50: Math.round(p50 - avg(previous, "p50")),
      p95: Math.round(p95 - avg(previous, "p95")),
      errorRate: round2(errorRate - avg(previous, "errorRate")),
    },
    sparkline: current.map((r) => r.uptime),
    latencySparkline: current.map((r) => r.p95),
  };
}

/** Per-service summary rows for the status grid. */
export function serviceStats(data, range = "7d") {
  const n = range === "24h" ? 1 : (RANGES[range]?.buckets ?? 7);
  return data.services.map((svc) => {
    const rows = svc.daily.slice(-n);
    return {
      id: svc.id, name: svc.name, status: svc.status,
      uptime: round2(avg(rows, "uptime")), uptime90: svc.uptime90,
      p50: svc.current.p50, p95: svc.current.p95, errorRate: svc.current.errorRate,
      checksPerMin: svc.checksPerMin,
      bars: svc.daily.map((d) => ({ date: d.date, uptime: d.uptime, status: gradeStatus(d.errorRate, d.p95) })),
    };
  });
}

/** Latency points for the chart; optionally one service (daily ranges). */
export function latencySeries(data, range = "7d", serviceId = null) {
  if (serviceId && range !== "24h") {
    const svc = data.services.find((s) => s.id === serviceId);
    if (svc) {
      const n = RANGES[range]?.buckets ?? 7;
      return svc.daily.slice(-n).map((d) => ({ label: d.date.slice(5), p50: d.p50, p95: d.p95, errorRate: d.errorRate }));
    }
  }
  const { current } = sliceForRange(data, range);
  return current.map((r) => ({
    label: range === "24h" ? `${String(r.hour).padStart(2, "0")}:00` : r.date.slice(5),
    p50: r.p50, p95: r.p95, errorRate: r.errorRate,
  }));
}

export function incidentStats(data) {
  const resolved = data.incidents.filter((i) => i.status === "resolved");
  const mttrMin = resolved.length ? Math.round(avg(resolved, "durationMin")) : 0;
  const bySeverity = { critical: 0, major: 0, minor: 0 };
  for (const inc of data.incidents) bySeverity[inc.severity]++;
  return {
    total: data.incidents.length,
    ongoing: data.incidents.length - resolved.length,
    resolved: resolved.length, mttrMin, bySeverity,
    longestMin: resolved.length ? Math.max(...resolved.map((i) => i.durationMin)) : 0,
  };
}

const RANGE_MINUTES = { "24h": 1440, "7d": 7 * 1440, "30d": 30 * 1440 };

/**
 * Services needing attention first: worst current status (down, then
 * degraded), then lowest uptime in the range, ties broken by slowest
 * p95. downtimeMin estimates minutes below 100% uptime in the window.
 */
export function reliabilityRanking(data, range = "7d", limit = 3) {
  const minutes = RANGE_MINUTES[range] ?? RANGE_MINUTES["7d"];
  const severity = { down: 0, degraded: 1, operational: 2 };
  return serviceStats(data, range)
    .map((s) => ({ ...s, downtimeMin: Math.round(((100 - s.uptime) / 100) * minutes) }))
    .sort((a, b) => severity[a.status] - severity[b.status] || a.uptime - b.uptime || b.p95 - a.p95)
    .slice(0, Math.max(0, limit));
}

export function regionMix(data) {
  return [...data.regions].sort((a, b) => b.share - a.share);
}

export function statusCodeMix(data) {
  const total = data.statusCodes.reduce((s, c) => s + c.share, 0);
  return data.statusCodes.map((c) => ({ ...c, share: round2((c.share / total) * 100) }));
}

/** One simulated live-check event (deterministic given the rng). */
export function nextCheckEvent(data, rand) {
  const svc = data.services[Math.floor(rand() * data.services.length)];
  const region = REGIONS[Math.floor(rand() * REGIONS.length)];
  const failed = svc.status === "down" ? rand() < 0.55 : svc.status === "degraded" ? rand() < 0.18 : rand() < 0.01;
  const latency = Math.round(svc.current.p50 * (0.7 + rand() * 0.9) * (failed ? 3.2 : 1));
  return {
    service: svc.name, region, ok: !failed, latencyMs: latency,
    code: failed ? [500, 502, 503, 504][Math.floor(rand() * 4)] : 200,
    at: new Date().toISOString(),
  };
}

/** Markdown status/incident report for export. */
export function buildReport(data, range = "7d") {
  const k = computeKpis(data, range);
  const stats = incidentStats(data);
  const rows = serviceStats(data, range)
    .map((s) => `| ${s.name} | ${s.status} | ${s.uptime.toFixed(2)}% | ${s.p50} ms | ${s.p95} ms | ${s.errorRate.toFixed(2)}% |`)
    .join("\n");
  const inc = data.incidents
    .map((i) => `- **${i.id}** [${i.severity}] ${i.serviceName}: ${i.title} — ${i.status}${i.status === "resolved" ? ` in ${formatDuration(i.durationMin)}` : ""}`)
    .join("\n");
  return `# UptimePulse status report (${range})

> Synthetic demo data — fictional services, not real monitoring.

- Overall uptime: **${k.uptime.toFixed(2)}%** (SLO target ${k.sloTarget}%)
- Latency p50 / p95: **${k.p50} ms / ${k.p95} ms**
- Error rate: **${k.errorRate.toFixed(2)}%**
- Checks: **${k.checksPerMin.toLocaleString()}/min** across ${data.services.length} services
- Active incidents: **${k.activeIncidents}** · MTTR: **${formatDuration(stats.mttrMin)}**
- Error budget remaining: **${k.errorBudgetRemaining.toFixed(1)}%**

## Services

| Service | Status | Uptime | p50 | p95 | Errors |
| --- | --- | ---: | ---: | ---: | ---: |
${rows}

## Incidents

${inc}

Generated by UptimePulse · ${new Date().toISOString().slice(0, 10)}
`;
}

/** Worst-of overall status across services, for a public status page. */
export function overallStatus(data) {
  const counts = { operational: 0, degraded: 0, down: 0 };
  for (const svc of data.services) counts[svc.status] = (counts[svc.status] ?? 0) + 1;
  const status = counts.down ? "down" : counts.degraded ? "degraded" : "operational";
  const label = status === "down" ? "Partial outage" : status === "degraded" ? "Degraded performance" : "All systems operational";
  return { status, label, counts, total: data.services.length };
}

/**
 * Shareable status badge (Markdown) + embed snippet (HTML iframe) for a
 * status page. Pure string building; `url` is escaped for attribute use.
 */
export function buildEmbedSnippet(data, { url = "", range = "7d" } = {}) {
  const { status, label, counts, total } = overallStatus(data);
  const k = computeKpis(data, range);
  const safeUrl = String(url).replace(/["<>]/g, (c) => ({ '"': "&quot;", "<": "&lt;", ">": "&gt;" }[c]));
  const summary = `${label} · ${counts.operational}/${total} operational · ${k.uptime.toFixed(2)}% uptime (${range})`;
  return {
    status, label, summary,
    markdown: safeUrl ? `[![UptimePulse status: ${summary}](${safeUrl})](${safeUrl})` : `UptimePulse status: ${summary}`,
    html: safeUrl
      ? `<iframe src="${safeUrl}" title="UptimePulse status: ${summary}" width="100%" height="480" loading="lazy" style="border:0"></iframe>`
      : `<!-- UptimePulse status: ${summary} -->`,
  };
}
