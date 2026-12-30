import { test } from "node:test";
import assert from "node:assert/strict";
import {
  seededRandom, generateDataset, computeKpis, serviceStats, latencySeries,
  incidentStats, regionMix, statusCodeMix, reliabilityRanking, nextCheckEvent, buildReport,
  percentile, formatDuration, gradeStatus, SLO_TARGET, overallStatus, buildEmbedSnippet,
} from "../src/engine.js";

const data = generateDataset({ seed: 42 });

test("dataset is deterministic for a fixed seed", () => {
  const a = generateDataset({ seed: 42 });
  const b = generateDataset({ seed: 42 });
  assert.deepEqual(a.services.map((s) => s.uptime90), b.services.map((s) => s.uptime90));
  assert.deepEqual(a.daily.map((d) => d.p95), b.daily.map((d) => d.p95));
});

test("different seeds produce different data", () => {
  const other = generateDataset({ seed: 99 });
  assert.notDeepEqual(data.daily.map((d) => d.p50), other.daily.map((d) => d.p50));
});

test("seededRandom stays within [0, 1)", () => {
  const rand = seededRandom(1);
  for (let i = 0; i < 1000; i++) { const v = rand(); assert.ok(v >= 0 && v < 1); }
});

test("dataset shape: 10 services, 90 daily points, 72 hourly points", () => {
  assert.equal(data.services.length, 10);
  assert.equal(data.daily.length, 90);
  assert.equal(data.hourly.length, 72);
  for (const svc of data.services) assert.equal(svc.daily.length, 90);
});

test("service status mix is realistic: operational, degraded and down present", () => {
  const statuses = new Set(data.services.map((s) => s.status));
  assert.ok(statuses.has("operational") && statuses.has("degraded") && statuses.has("down"));
});

test("gradeStatus thresholds", () => {
  assert.equal(gradeStatus(0.1, 200), "operational");
  assert.equal(gradeStatus(1.5, 300), "degraded");
  assert.equal(gradeStatus(0.2, 900), "degraded");
  assert.equal(gradeStatus(9, 300), "down");
  assert.equal(gradeStatus(0.2, 2600), "down");
});

test("KPIs are sane for every range", () => {
  for (const range of ["24h", "7d", "30d"]) {
    const k = computeKpis(data, range);
    assert.ok(k.uptime > 95 && k.uptime <= 100, `${range} uptime ${k.uptime}`);
    assert.ok(k.p95 > k.p50, "p95 exceeds p50");
    assert.equal(k.checksPerMin, 4375);
    assert.equal(k.activeIncidents, 3);
    assert.equal(k.sloTarget, SLO_TARGET);
    assert.ok(k.errorBudgetRemaining >= 0 && k.errorBudgetRemaining <= 100);
  }
});

test("error budget is tighter during the ongoing-outage 24h window", () => {
  assert.ok(computeKpis(data, "24h").errorBudgetRemaining <= computeKpis(data, "30d").errorBudgetRemaining);
});

test("serviceStats bars cover 90 days with valid statuses", () => {
  for (const row of serviceStats(data, "7d")) {
    assert.equal(row.bars.length, 90);
    assert.ok(row.uptime > 90 && row.uptime <= 100);
    for (const bar of row.bars) assert.ok(["operational", "degraded", "down"].includes(bar.status));
  }
});

test("latencySeries respects range lengths and service filter", () => {
  assert.equal(latencySeries(data, "24h").length, 24);
  assert.equal(latencySeries(data, "7d").length, 7);
  assert.equal(latencySeries(data, "30d").length, 30);
  const svc = latencySeries(data, "7d", "payments-api");
  assert.equal(svc.length, 7);
  assert.ok(svc.every((p) => p.p95 >= p.p50));
});

test("incidentStats MTTR and severity counts", () => {
  const stats = incidentStats(data);
  assert.equal(stats.total, data.incidents.length);
  assert.equal(stats.ongoing + stats.resolved, stats.total);
  assert.equal(stats.bySeverity.critical + stats.bySeverity.major + stats.bySeverity.minor, stats.total);
  assert.ok(stats.mttrMin > 0 && stats.longestMin >= stats.mttrMin);
});

test("regionMix is sorted by share and shares sum to 100", () => {
  const regions = regionMix(data);
  assert.equal(regions.reduce((s, r) => s + r.share, 0), 100);
  for (let i = 1; i < regions.length; i++) assert.ok(regions[i - 1].share >= regions[i].share);
});

test("statusCodeMix shares sum to ~100", () => {
  const total = statusCodeMix(data).reduce((s, c) => s + c.share, 0);
  assert.ok(Math.abs(total - 100) < 0.1);
});

test("nextCheckEvent produces valid simulated checks", () => {
  const rand = seededRandom(7);
  for (let i = 0; i < 200; i++) {
    const ev = nextCheckEvent(data, rand);
    assert.ok(ev.latencyMs > 0);
    assert.ok(ev.ok ? ev.code === 200 : ev.code >= 500);
    assert.ok(data.services.some((s) => s.name === ev.service));
  }
});

test("percentile and formatDuration helpers", () => {
  assert.equal(percentile([10, 20, 30, 40], 50), 20);
  assert.equal(percentile([10, 20, 30, 40], 95), 40);
  assert.equal(percentile([], 95), 0);
  assert.equal(formatDuration(45), "45m");
  assert.equal(formatDuration(90), "1h 30m");
  assert.equal(formatDuration(120), "2h");
  assert.equal(formatDuration(null), "ongoing");
});

test("buildReport is honest markdown with all services", () => {
  const report = buildReport(data, "7d");
  assert.match(report, /Synthetic demo data/);
  assert.match(report, /Overall uptime/);
  assert.match(report, /MTTR/);
  for (const svc of data.services) assert.ok(report.includes(svc.name), svc.name);
});

test("overallStatus is worst-of across services", () => {
  const o = overallStatus(data);
  assert.equal(o.total, data.services.length);
  assert.equal(o.counts.operational + o.counts.degraded + o.counts.down, o.total);
  assert.equal(o.status, o.counts.down ? "down" : o.counts.degraded ? "degraded" : "operational");
  const healthy = { services: [{ status: "operational" }, { status: "operational" }] };
  assert.equal(overallStatus(healthy).label, "All systems operational");
});

test("buildEmbedSnippet produces escaped markdown + iframe snippets", () => {
  const out = buildEmbedSnippet(data, { url: 'https://example.com/status?a="x"', range: "7d" });
  assert.match(out.summary, /operational/);
  assert.match(out.markdown, /^\[!\[UptimePulse status:/);
  assert.match(out.html, /^<iframe src="https:\/\/example\.com\/status\?a=&quot;x&quot;"/);
  assert.ok(!out.html.includes('a="x"'), "url quotes are escaped");
  const bare = buildEmbedSnippet(data);
  assert.match(bare.markdown, /^UptimePulse status:/);
  assert.match(bare.html, /^<!-- UptimePulse status:/);
});

test("reliabilityRanking surfaces worst status first with downtime estimate", () => {
  for (const range of ["24h", "7d", "30d"]) {
    const rows = reliabilityRanking(data, range, 3);
    assert.equal(rows.length, 3);
    assert.equal(rows[0].status, "down");
    assert.ok(rows.slice(1).every((r) => r.status === "degraded"));
    for (const row of rows) assert.ok(row.downtimeMin >= 0);
  }
  assert.equal(reliabilityRanking(data, "7d", 0).length, 0);
  assert.ok(reliabilityRanking(data, "30d", 1)[0].downtimeMin >= reliabilityRanking(data, "24h", 1)[0].downtimeMin);
});
