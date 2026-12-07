import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { Activity, CircleDollarSign, LayoutDashboard, RefreshCw, ShieldAlert, Workflow } from 'lucide-react';

const UsageChart = lazy(() => import('./UsageChart'));

type ServiceMetric = { service: string; requests: number; errors: number; errorRate: number | null; cost: number; p95: number | null; regions: string[] };
type DailyMetric = { date: string; requests: number; errors: number; errorRate: number | null; cost: number; records: number };
type WarningSet = { invalidRecords: number; exactDuplicates: number; normalizedServices: number; negativeCosts: number; missingLatency: number };
type Alert = { severity: 'critical' | 'warning'; service: string; title: string; detail: string };
type Summary = { requests: number; errors: number; errorRate: number | null; cost: number; records: number; daily: DailyMetric[]; services: ServiceMetric[]; warnings: WarningSet; alerts: Alert[] };

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNumber(value: unknown): value is number { return typeof value === 'number' && Number.isFinite(value); }
function isNullableNumber(value: unknown): value is number | null { return value === null || isNumber(value); }
function isWarningSet(value: unknown): value is WarningSet {
  return isObject(value) && ['invalidRecords', 'exactDuplicates', 'normalizedServices', 'negativeCosts', 'missingLatency'].every((key) => isNumber(value[key]));
}
function isServiceMetric(value: unknown): value is ServiceMetric {
  return isObject(value) && typeof value.service === 'string' && isNumber(value.requests) && isNumber(value.errors) &&
    isNullableNumber(value.errorRate) && isNumber(value.cost) && isNullableNumber(value.p95) &&
    Array.isArray(value.regions) && value.regions.every((region) => typeof region === 'string');
}
function isSummary(value: unknown): value is Summary {
  return isObject(value) && isNumber(value.requests) && isNumber(value.errors) && isNullableNumber(value.errorRate) &&
    isNumber(value.cost) && isNumber(value.records) && Array.isArray(value.daily) && value.daily.every((day) =>
      isObject(day) && typeof day.date === 'string' && isNumber(day.requests) && isNumber(day.errors) &&
      isNullableNumber(day.errorRate) && isNumber(day.cost) && isNumber(day.records)) &&
    Array.isArray(value.services) && value.services.every(isServiceMetric) && isWarningSet(value.warnings) &&
    Array.isArray(value.alerts) && value.alerts.every((alert) => isObject(alert) &&
      (alert.severity === 'critical' || alert.severity === 'warning') && typeof alert.service === 'string' &&
      typeof alert.title === 'string' && typeof alert.detail === 'string');
}
function isServicesResponse(value: unknown): value is { services: ServiceMetric[]; warnings: WarningSet } {
  return isObject(value) && Array.isArray(value.services) && value.services.every(isServiceMetric) && isWarningSet(value.warnings);
}

const emptyWarnings: WarningSet = { invalidRecords: 0, exactDuplicates: 0, normalizedServices: 0, negativeCosts: 0, missingLatency: 0 };
const formatNumber = (value: number) => new Intl.NumberFormat('en-US').format(Math.round(value));
const formatMoney = (value: number) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);
const formatRate = (value: number | null) => value === null ? '—' : `${(value * 100).toFixed(2)}%`;
const prettyService = (value: string) => value.split('-').map((part) => part[0]?.toUpperCase() + part.slice(1)).join(' ');

export default function App() {
  const [serviceFilter, setServiceFilter] = useState('all');
  const [from, setFrom] = useState('2026-10-01');
  const [to, setTo] = useState('2026-10-30');
  const [reloadKey, setReloadKey] = useState(0);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [services, setServices] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    setLoading(true); setError('');
    const params = new URLSearchParams();
    if (from) params.set('from', from);
    if (to) params.set('to', to);
    if (serviceFilter !== 'all') params.set('service', serviceFilter);
    const query = `?${params.toString()}`;
    Promise.all([fetch(`/api/summary${query}`), fetch('/api/services')]).then(async ([summaryRes, servicesRes]) => {
      if (!summaryRes.ok || !servicesRes.ok) throw new Error('The service data could not be loaded. Check that the API is running.');
      const [summaryPayload, servicesPayload] = await Promise.all([summaryRes.json(), servicesRes.json()]);
      if (!isSummary(summaryPayload) || !isServicesResponse(servicesPayload)) throw new Error('The service API returned invalid data.');
      return { data: summaryPayload, serviceData: servicesPayload };
    }).then(({ data, serviceData }) => {
      if (!alive) return;
      setSummary(data); setServices(serviceData.services.map((item) => item.service));
    }).catch((reason: unknown) => { if (alive) setError(reason instanceof Error ? reason.message : 'Something went wrong.'); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [serviceFilter, from, to, reloadKey]);

  const warnings = summary?.warnings ?? emptyWarnings;
  const qualityCount = warnings.invalidRecords + warnings.exactDuplicates + warnings.normalizedServices + warnings.negativeCosts + warnings.missingLatency;
  const trend = useMemo(() => summary?.daily.map((day) => ({ ...day, label: new Date(`${day.date}T00:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }), errorPercent: day.errorRate === null ? null : day.errorRate * 100 })) ?? [], [summary]);

  return <div className="app-shell">
    <aside className="sidebar">
      <div className="brand"><div className="brand-mark"><Workflow size={19} /></div><span>service ops<span className="brand-dot">.</span></span></div>
      <div className="workspace-label">WORKSPACE</div>
      <div className="workspace"><div className="workspace-icon">S</div><div><strong>Service workspace</strong><small>Operations team</small></div><span className="chevron">⌄</span></div>
      <div className="nav-label">MONITORING</div>
      <nav><div className="nav-item active"><LayoutDashboard size={17} />Overview</div></nav>
      <div className="sidebar-bottom"><div className="avatar">OL</div><div><strong>Nasrullah</strong><small>Service team</small></div></div>
    </aside>

    <main className="main-area">
      <header className="topbar"><div className="breadcrumbs">Operations <span>/</span> <strong>Overview</strong></div><div className="top-actions"><span className="live-pill"><i />{!loading && summary ? summary.alerts.length ? `${summary.alerts.length} active alerts` : 'No active alerts' : 'Checking services'}</span></div></header>
      <div className="content">
        <div className="page-heading"><div><div className="eyebrow">MONITORING OVERVIEW</div><h1>Service operations</h1><p>A clear view of usage, reliability, and spend across your services.</p></div><div className="date-range"><label>From<input aria-label="Start date" type="date" value={from} onChange={(event) => setFrom(event.target.value)} /></label><span>–</span><label>To<input aria-label="End date" type="date" value={to} onChange={(event) => setTo(event.target.value)} /></label></div></div>

        {loading && <div className="state-card"><span className="spinner" />Loading service data…</div>}
        {error && <div className="state-card error-state"><ShieldAlert size={20} /><div><strong>Unable to load dashboard</strong><p>{error}</p><button onClick={() => setReloadKey((value) => value + 1)}>Try again</button></div></div>}
        {!loading && !error && summary && <>
          <div className="filter-row"><div className="filter-label">Service</div><select value={serviceFilter} onChange={(event) => setServiceFilter(event.target.value)} aria-label="Filter by service"><option value="all">All services</option>{services.map((service) => <option key={service} value={service}>{prettyService(service)}</option>)}</select><span className="filter-note">Showing {summary.records} service records</span><button className="refresh-button" onClick={() => setReloadKey((value) => value + 1)}><RefreshCw size={14} />Refresh</button></div>
          <section className="metric-grid">
            <MetricCard label="Total requests" value={formatNumber(summary.requests)} detail="Across selected services" icon={<Activity size={17} />} tone="blue" />
            <MetricCard label="Weighted error rate" value={formatRate(summary.errorRate)} detail="Errors ÷ total requests" icon={<ShieldAlert size={17} />} tone="orange" />
            <MetricCard label="Operating cost" value={formatMoney(summary.cost)} detail="Valid cost, USD" icon={<CircleDollarSign size={17} />} tone="green" />
            <MetricCard label="Services monitored" value={String(summary.services.length).padStart(2, '0')} detail={`${new Set(summary.services.flatMap((service) => service.regions)).size} regions reporting`} icon={<Workflow size={17} />} tone="purple" />
          </section>

          <section className="panel trend-panel"><div className="panel-heading"><div><h2>Usage & reliability</h2><p>Daily request volume and error rate</p></div><div className="chart-legend"><span><i className="legend-requests" />Requests</span><span><i className="legend-errors" />Error rate</span></div></div>
            {trend.length === 0 ? <div className="empty-state">No usage data for this selection.</div> : <div className="chart-wrap"><Suspense fallback={<div className="empty-state">Loading chart…</div>}><UsageChart data={trend} /></Suspense></div>}
          </section>

          <div className="lower-grid">
            <section className="panel table-panel"><div className="panel-heading"><div><h2>Service performance</h2><p>Health and usage by service</p></div></div>
              {summary.services.length === 0 ? <div className="empty-state">No services match this filter.</div> : <div className="table-scroll"><table><thead><tr><th>SERVICE</th><th>REQUESTS</th><th>ERROR RATE</th><th>MEDIAN RECORDED P95</th><th>SPEND</th></tr></thead><tbody>{summary.services.map((service) => <tr key={service.service}><td><div className="service-name"><span className={`service-badge badge-${service.service.split('-')[0]}`}>{service.service.slice(0, 1).toUpperCase()}</span><div><strong>{prettyService(service.service)}</strong><small>{service.regions.join(', ')}</small></div></div></td><td className="numeric">{formatNumber(service.requests)}</td><td><span className={`rate ${service.errorRate !== null && service.errorRate >= 0.015 ? 'rate-high' : ''}`}>{service.errorRate === null ? '—' : <><i />{formatRate(service.errorRate)}</>}</span></td><td className="numeric">{service.p95 === null ? <span className="muted">No data</span> : `${Math.round(service.p95)} ms`}</td><td className="numeric cost-cell">{formatMoney(service.cost)}</td></tr>)}</tbody></table></div>}
              <div className="table-foot"><span>Showing {summary.services.length} services</span><span>Sorted by request volume <span className="sort-icon">↓</span></span></div>
            </section>
            <section className="panel alert-panel"><div className="panel-heading"><div><h2>Operational alerts <span className="alert-total">{summary.alerts.length}</span></h2><p>Automatically surfaced from usage data</p></div></div>
              <div className="alert-list">{summary.alerts.length === 0 ? <div className="empty-state">{summary.records === 0 ? 'No data to evaluate alerts for this selection.' : 'No active alerts. Services are within thresholds.'}</div> : summary.alerts.slice(0, 5).map((alert) => <div className="alert-item" key={`${alert.service}-${alert.title}`}><div className={`alert-icon ${alert.severity}`}><span>{alert.severity === 'critical' ? '!' : '⌁'}</span></div><div className="alert-copy"><strong>{alert.title}</strong><small>{prettyService(alert.service)} · {alert.detail}</small><em>{alert.severity === 'critical' ? 'Critical' : 'Warning'} · Selected period</em></div></div>)}</div>
            </section>
          </div>

          {qualityCount > 0 && <section className="quality-banner"><div className="quality-icon"><ShieldAlert size={16} /></div><div><strong>Dataset-wide quality notes</strong><p>{[warnings.exactDuplicates && `${warnings.exactDuplicates} duplicate removed`, warnings.normalizedServices && `${warnings.normalizedServices} service ID normalized`, warnings.negativeCosts && `${warnings.negativeCosts} negative cost excluded`, warnings.missingLatency && `${warnings.missingLatency} missing latency value${warnings.missingLatency > 1 ? 's' : ''}`, warnings.invalidRecords && `${warnings.invalidRecords} invalid record${warnings.invalidRecords > 1 ? 's' : ''} skipped`].filter(Boolean).join(' · ')}.</p></div></section>}
        </>}
        <footer><span>Service Operations</span><span><i className="footer-live" />Local dataset <span className="footer-sep">·</span> Refresh to reload</span></footer>
      </div>
    </main>
  </div>;
}

function MetricCard({ label, value, detail, icon, tone }: { label: string; value: string; detail: string; icon: React.ReactNode; tone: string }) {
  return <div className="metric-card"><div className="metric-top"><span>{label}</span><span className={`metric-icon ${tone}`}>{icon}</span></div><div className="metric-value">{value}</div><div className="metric-bottom"><span>{detail}</span></div></div>;
}

