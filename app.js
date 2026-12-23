import {
  generateDataset, computeKpis, serviceStats, latencySeries, incidentStats,
  regionMix, statusCodeMix, nextCheckEvent, buildReport, buildEmbedSnippet, formatDuration, seededRandom,
} from "./src/engine.js";

const data = generateDataset({ seed: 42 });
const state = { range: "7d", selected: null, query: "", status: "all", feedPaused: false };
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

/* ---------- accent theme ---------- */
function setAccent(name) {
  document.body.dataset.accent = name;
  localStorage.setItem("uptimepulse-accent", name);
  document.querySelectorAll(".swatch").forEach((b) => b.classList.toggle("active", b.dataset.accent === name));
}
document.querySelectorAll(".swatch").forEach((b) => b.addEventListener("click", () => setAccent(b.dataset.accent)));
setAccent(localStorage.getItem("uptimepulse-accent") || "teal");

/* ---------- helpers ---------- */
function sparkline(values, w = 220, h = 34) {
  const min = Math.min(...values), max = Math.max(...values), span = max - min || 1;
  const pts = values.map((v, i) => `${(i / (values.length - 1)) * w},${h - 3 - ((v - min) / span) * (h - 6)}`).join(" ");
  return `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true">
    <polyline points="${pts}" fill="none" stroke="var(--accent)" stroke-width="2" stroke-linejoin="round"/></svg>`;
}
function deltaHtml(value, unit, invert = false) {
  if (value === 0) return `<span class="delta flat">— vs prev period</span>`;
  const good = invert ? value < 0 : value > 0;
  const arrow = value > 0 ? "▲" : "▼";
  return `<span class="delta ${good ? "good" : "bad"}">${arrow} ${Math.abs(value)}${unit} vs prev period</span>`;
}
function countUp(el, target, decimals = 0) {
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reduced) { el.textContent = target.toFixed(decimals); return; }
  const start = performance.now(), dur = 650;
  const tick = (now) => {
    const p = Math.min(1, (now - start) / dur);
    el.textContent = (target * (1 - (1 - p) ** 3)).toFixed(decimals);
    if (p < 1) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

/* ---------- renderers ---------- */
function renderBudget(k) {
  const pct = k.errorBudgetRemaining;
  const r = 44, c = 2 * Math.PI * r;
  const colour = pct > 40 ? "var(--ok)" : pct > 10 ? "var(--warn)" : "var(--bad)";
  $("budgetRing").innerHTML = `<svg viewBox="0 0 104 104" width="104" height="104">
    <circle cx="52" cy="52" r="${r}" fill="none" stroke="var(--border)" stroke-width="9"/>
    <circle cx="52" cy="52" r="${r}" fill="none" stroke="${colour}" stroke-width="9" stroke-linecap="round"
      stroke-dasharray="${c}" stroke-dashoffset="${c * (1 - pct / 100)}" transform="rotate(-90 52 52)"/>
    <text x="52" y="50" text-anchor="middle" fill="var(--text)" font-size="21" font-weight="800">${pct.toFixed(0)}%</text>
    <text x="52" y="67" text-anchor="middle" fill="var(--muted)" font-size="10">remaining</text></svg>`;
  $("budgetNote").textContent = `SLO ${k.sloTarget}% · ${state.range} window`;
}

function renderKpis() {
  const k = computeKpis(data, state.range);
  const stats = incidentStats(data);
  $("statusLine").innerHTML = k.activeIncidents
    ? `<span class="pulse-dot"></span>${k.activeIncidents} active incident${k.activeIncidents > 1 ? "s" : ""} · MTTR ${formatDuration(stats.mttrMin)} · simulated data`
    : `All systems operational · simulated data`;
  $("kpis").innerHTML = `
    <article class="kpi"><div class="kpi-label">Overall uptime</div>
      <div class="kpi-value"><span data-count="${k.uptime}" data-dec="2">0</span><small>%</small></div>
      ${deltaHtml(k.deltas.uptime, " pts")}${sparkline(k.sparkline)}</article>
    <article class="kpi"><div class="kpi-label">Latency p50 / p95</div>
      <div class="kpi-value"><span data-count="${k.p50}">0</span><small> / ${k.p95} ms</small></div>
      ${deltaHtml(k.deltas.p95, " ms p95", true)}${sparkline(k.latencySparkline)}</article>
    <article class="kpi"><div class="kpi-label">Active incidents</div>
      <div class="kpi-value"><span data-count="${k.activeIncidents}">0</span><small> of ${stats.total} total</small></div>
      <span class="delta ${k.activeIncidents ? "bad" : "good"}">${stats.bySeverity.critical} critical · ${stats.bySeverity.major} major · ${stats.bySeverity.minor} minor</span>
      ${sparkline(data.daily.slice(-14).map((d) => d.errorRate))}</article>
    <article class="kpi"><div class="kpi-label">Checks / min</div>
      <div class="kpi-value"><span data-count="${k.checksPerMin}">0</span><small> across ${data.services.length} services</small></div>
      <span class="delta flat">error rate ${k.errorRate.toFixed(2)}% ${k.deltas.errorRate > 0 ? "▲" : "▼"} ${Math.abs(k.deltas.errorRate)} pts</span>
      ${sparkline(data.hourly.slice(-24).map((h) => h.checks))}</article>`;
  document.querySelectorAll("[data-count]").forEach((el) =>
    countUp(el, Number(el.dataset.count), Number(el.dataset.dec || 0)));
  renderBudget(k);
}

function renderServices() {
  const rows = serviceStats(data, state.range).filter((s) =>
    (state.status === "all" || s.status === state.status) &&
    s.name.toLowerCase().includes(state.query.toLowerCase()));
  $("serviceEmpty").hidden = rows.length > 0;
  $("serviceGrid").innerHTML = rows.map((s) => `
    <button class="service ${state.selected === s.id ? "selected" : ""}" data-service="${s.id}"
      aria-pressed="${state.selected === s.id}" title="Click for detail">
      <span class="service-top"><span class="service-name">${esc(s.name)}</span>
      <span class="badge ${s.status}">${s.status}</span></span>
      <span class="service-meta"><span>uptime <b>${s.uptime.toFixed(2)}%</b></span>
      <span>p95 <b>${s.p95} ms</b></span><span>err <b>${s.errorRate.toFixed(2)}%</b></span></span>
      <span class="bars">${s.bars.map((b) =>
        `<i class="${b.status}" style="height:${Math.max(22, (b.uptime - 90) * 7.8)}%" title="${b.date}: ${b.uptime.toFixed(2)}%"></i>`).join("")}</span>
      <span class="bars-caption"><span>90 days ago</span><span>${s.uptime90.toFixed(2)}% · today</span></span>
    </button>`).join("");
  document.querySelectorAll("[data-service]").forEach((el) =>
    el.addEventListener("click", () => selectService(el.dataset.service)));
}

function selectService(id) {
  state.selected = state.selected === id ? null : id;
  renderServices(); renderDetail(); renderCharts();
}

function renderDetail() {
  const panel = $("serviceDetail");
  if (!state.selected) { panel.hidden = true; return; }
  const s = serviceStats(data, state.range).find((x) => x.id === state.selected);
  const incs = data.incidents.filter((i) => i.serviceId === s.id);
  panel.hidden = false;
  panel.innerHTML = `
    <div class="panel-head"><h2>${esc(s.name)} <span class="badge ${s.status}">${s.status}</span></h2>
    <button class="btn small" id="detailClose">Clear selection</button></div>
    <div class="detail-grid">
      <div><span>Uptime (${state.range})</span><b>${s.uptime.toFixed(2)}%</b></div>
      <div><span>Uptime (90d)</span><b>${s.uptime90.toFixed(2)}%</b></div>
      <div><span>p50 / p95</span><b>${s.p50} / ${s.p95} ms</b></div>
      <div><span>Error rate</span><b>${s.errorRate.toFixed(2)}%</b></div>
      <div><span>Checks / min</span><b>${s.checksPerMin}</b></div>
      <div><span>Incidents</span><b>${incs.length}</b></div>
    </div>
    <p class="panel-note" style="margin:12px 0 0">${incs.length
      ? incs.map((i) => `${i.id}: ${esc(i.title)} (${i.status})`).join(" · ")
      : "No incidents recorded for this service in the demo window."}
      Latency chart below is filtered to this service${state.range === "24h" ? " (daily ranges only — showing global hourly)" : ""}.</p>`;
  $("detailClose").addEventListener("click", () => selectService(s.id));
}

function lineChart(points, keys, colours, unit) {
  const w = 640, h = 230, pad = { l: 44, r: 12, t: 14, b: 30 };
  const max = Math.max(...points.flatMap((p) => keys.map((k) => p[k]))) * 1.15 || 1;
  const x = (i) => pad.l + (i / Math.max(1, points.length - 1)) * (w - pad.l - pad.r);
  const y = (v) => h - pad.b - (v / max) * (h - pad.t - pad.b);
  const grid = [0, 0.5, 1].map((f) => {
    const v = max * f;
    return `<line x1="${pad.l}" x2="${w - pad.r}" y1="${y(v)}" y2="${y(v)}" stroke="var(--border)" stroke-dasharray="3 4"/>
      <text class="chart-label" x="${pad.l - 6}" y="${y(v) + 3}" text-anchor="end">${unit === "%" ? v.toFixed(1) : Math.round(v)}${unit}</text>`;
  }).join("");
  const lines = keys.map((k, ki) => {
    const pts = points.map((p, i) => `${x(i)},${y(p[k])}`).join(" ");
    const area = ki === keys.length - 1
      ? `<polygon points="${pad.l},${h - pad.b} ${pts} ${x(points.length - 1)},${h - pad.b}"
           fill="${colours[ki]}" opacity="0.13"/>` : "";
    return `${area}<polyline points="${pts}" fill="none" stroke="${colours[ki]}" stroke-width="2.4" stroke-linejoin="round"/>
      ${points.map((p, i) => `<circle cx="${x(i)}" cy="${y(p[k])}" r="7" fill="transparent"><title>${p.label} · ${k} ${p[k]}${unit}</title></circle>`).join("")}`;
  }).join("");
  const step = Math.ceil(points.length / 7);
  const labels = points.map((p, i) => i % step === 0
    ? `<text class="chart-label" x="${x(i)}" y="${h - 8}" text-anchor="middle">${p.label}</text>` : "").join("");
  return `<svg viewBox="0 0 ${w} ${h}" width="100%" role="img" aria-label="Chart">${grid}${lines}${labels}</svg>`;
}

function renderCharts() {
  const svc = state.selected ? data.services.find((s) => s.id === state.selected) : null;
  $("latencyTitle").textContent = svc && state.range !== "24h"
    ? `Latency — ${svc.name}` : "Latency — p50 vs p95";
  const points = latencySeries(data, state.range, state.selected);
  $("latencyChart").innerHTML = lineChart(points, ["p50", "p95"], ["var(--accent)", "var(--accent-2)"], "ms");
  $("errorChart").innerHTML = lineChart(points, ["errorRate"], ["var(--bad)"], "%");
}

function renderIncidents() {
  const stats = incidentStats(data);
  $("mttrNote").textContent = `MTTR ${formatDuration(stats.mttrMin)} · longest ${formatDuration(stats.longestMin)}`;
  $("incidentList").innerHTML = data.incidents.map((i) => `
    <li class="${i.status}">
      <div class="inc-title">${esc(i.title)}<span class="sev ${i.severity}">${i.severity}</span></div>
      <div class="inc-meta">${i.id} · ${esc(i.serviceName)} · started ${new Date(i.startedAt).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}
      · ${i.status === "ongoing" ? `<b style="color:var(--bad)">ongoing</b>` : `resolved in ${formatDuration(i.durationMin)}`}</div>
    </li>`).join("");
}

function renderRegions() {
  const regions = regionMix(data);
  const max = Math.max(...regions.map((r) => r.latencyMs));
  $("regionPanel").innerHTML = regions.map((r) => `
    <div class="bar-row"><span>${esc(r.region)}</span>
      <span class="bar-track"><span class="bar-fill" style="display:block;width:${(r.latencyMs / max) * 100}%"></span></span>
      <span class="nums">${r.latencyMs} ms · ${r.share}% · ${r.uptime.toFixed(2)}%</span></div>`).join("");
  const colours = { "2xx": "var(--ok)", "3xx": "var(--accent-2)", "4xx": "var(--warn)", "5xx": "var(--bad)" };
  const codes = statusCodeMix(data);
  $("statusCodePanel").innerHTML = `
    <div class="code-mix">${codes.map((c) => `<i style="width:${c.share}%;background:${colours[c.code]}" title="${c.code}: ${c.share}%"></i>`).join("")}</div>
    <div class="code-legend">${codes.map((c) => `<span><i class="dot" style="background:${colours[c.code]};margin:0 5px 0 0"></i>${c.code} ${c.share.toFixed(1)}%</span>`).join("")}</div>`;
}

/* ---------- live feed (simulated) ---------- */
const feedRand = seededRandom(7);
function pushFeed() {
  if (state.feedPaused) return;
  const ev = nextCheckEvent(data, feedRand);
  const li = document.createElement("li");
  li.innerHTML = `<span class="t">${new Date(ev.at).toLocaleTimeString([], { hour12: false })}</span>
    <span class="${ev.ok ? "ok" : "fail"}">${ev.code}</span>
    <span class="grow">${esc(ev.service)} · ${esc(ev.region)}</span>
    <span>${ev.latencyMs} ms</span>`;
  const list = $("feedList");
  list.prepend(li);
  while (list.children.length > 9) list.lastChild.remove();
}
$("feedToggle").addEventListener("click", () => {
  state.feedPaused = !state.feedPaused;
  $("feedToggle").textContent = state.feedPaused ? "Resume" : "Pause";
});
for (let i = 0; i < 6; i++) pushFeed();
setInterval(pushFeed, 2200);

/* ---------- controls ---------- */
document.querySelectorAll("[data-range]").forEach((b) => b.addEventListener("click", () => {
  state.range = b.dataset.range;
  document.querySelectorAll("[data-range]").forEach((x) => x.classList.toggle("active", x === b));
  renderAll();
}));
$("serviceSearch").addEventListener("input", (e) => { state.query = e.target.value; renderServices(); });
$("statusFilter").addEventListener("change", (e) => { state.status = e.target.value; renderServices(); });
document.addEventListener("keydown", (e) => {
  if (e.key === "/" && !/INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName)) {
    e.preventDefault(); $("serviceSearch").focus();
  }
  if (e.key === "Escape") {
    $("serviceSearch").value = ""; state.query = ""; renderServices(); $("serviceSearch").blur();
  }
});
$("exportBtn").addEventListener("click", () => {
  const blob = new Blob([buildReport(data, state.range)], { type: "text/markdown" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `uptimepulse-report-${state.range}.md`;
  a.click();
  URL.revokeObjectURL(a.href);
});
$("embedBtn").addEventListener("click", async (e) => {
  const btn = e.currentTarget;
  const { html } = buildEmbedSnippet(data, { url: location.href, range: state.range });
  try {
    await navigator.clipboard.writeText(html);
    btn.textContent = "Embed snippet copied";
  } catch {
    btn.textContent = "Copy failed — clipboard unavailable";
  }
  setTimeout(() => { btn.textContent = "Copy embed snippet"; }, 2500);
});
document.querySelectorAll(".nav a").forEach((a) => a.addEventListener("click", () => {
  $("embedBtn").addEventListener("click", async (e) => {
  const btn = e.currentTarget;
  const { html } = buildEmbedSnippet(data, { url: location.href, range: state.range });
  try {
    await navigator.clipboard.writeText(html);
    btn.textContent = "Embed snippet copied";
  } catch {
    btn.textContent = "Copy failed — clipboard unavailable";
  }
  setTimeout(() => { btn.textContent = "Copy embed snippet"; }, 2500);
});
document.querySelectorAll(".nav a").forEach((x) => x.classList.toggle("active", x === a));
}));

function renderAll() { renderKpis(); renderServices(); renderDetail(); renderCharts(); }
renderAll(); renderIncidents(); renderRegions();
