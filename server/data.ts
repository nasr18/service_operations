import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { z } from 'zod';

const recordSchema = z.object({
  date: z.iso.date(),
  service: z.string().refine((value) => value.trim().length > 0),
  region: z.string().refine((value) => value.trim().length > 0),
  requests: z.number().finite().int().nonnegative(),
  errors: z.number().finite().int().nonnegative(),
  p95_ms: z.number().finite().positive().nullable().optional(),
  cost_usd: z.number().finite(),
}).strict().superRefine((record, context) => {
  if (record.errors > record.requests) {
    context.addIssue({ code: 'custom', path: ['errors'], message: 'Errors cannot exceed requests.' });
  }
});

export type UsageRecord = Omit<z.infer<typeof recordSchema>, 'p95_ms'> & { p95_ms: number | null };
export type QualityWarnings = {
  invalidRecords: number;
  exactDuplicates: number;
  normalizedServices: number;
  negativeCosts: number;
  missingLatency: number;
};

export function normalizeRecords(input: unknown): { records: UsageRecord[]; warnings: QualityWarnings } {
  const warnings: QualityWarnings = { invalidRecords: 0, exactDuplicates: 0, normalizedServices: 0, negativeCosts: 0, missingLatency: 0 };
  if (!Array.isArray(input)) throw new Error('Dataset must be a JSON array.');
  const records: UsageRecord[] = [];
  const seen = new Set<string>();

  for (const candidate of input) {
    const parsed = recordSchema.safeParse(candidate);
    if (!parsed.success) { warnings.invalidRecords += 1; continue; }
    const rawRecord = candidate as Record<string, unknown>;
    const identity = JSON.stringify(Object.keys(rawRecord).sort().map((key) => [key, rawRecord[key]]));
    if (seen.has(identity)) { warnings.exactDuplicates += 1; continue; }
    seen.add(identity);
    const service = parsed.data.service.trim().toLowerCase();
    if (service !== parsed.data.service) warnings.normalizedServices += 1;
    const record: UsageRecord = { ...parsed.data, service, region: parsed.data.region.trim(), p95_ms: parsed.data.p95_ms ?? null };
    if (record.cost_usd < 0) warnings.negativeCosts += 1;
    if (record.p95_ms === null) warnings.missingLatency += 1;
    records.push(record);
  }
  return { records, warnings };
}

export function loadDataset(filePath = resolve(process.cwd(), 'service-usage.json')) {
  let input: unknown;
  try { input = JSON.parse(readFileSync(filePath, 'utf8')); }
  catch (error) { throw new Error(`Could not load service-usage.json: ${error instanceof Error ? error.message : 'unknown error'}`); }
  return normalizeRecords(input);
}

export type Filters = { service?: string; from?: string; to?: string };

const filterSchema = z.object({
  service: z.string().trim().min(1).optional(),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
}).strict().superRefine((filters, context) => {
  if (filters.from && filters.to && filters.from > filters.to) {
    context.addIssue({ code: 'custom', path: ['to'], message: 'End date must be on or after start date.' });
  }
});

export function validateFilters(input: unknown) {
  return filterSchema.safeParse(input);
}

export function filterRecords(records: UsageRecord[], filters: Filters): UsageRecord[] {
  return records.filter((record) =>
    (!filters.service || record.service === filters.service.trim().toLowerCase()) &&
    (!filters.from || record.date >= filters.from) && (!filters.to || record.date <= filters.to));
}

function summarize(records: UsageRecord[]) {
  const requests = records.reduce((sum, record) => sum + record.requests, 0);
  const errors = records.reduce((sum, record) => sum + record.errors, 0);
  const cost = records.reduce((sum, record) => sum + (record.cost_usd >= 0 ? record.cost_usd : 0), 0);
  return { requests, errors, errorRate: requests ? errors / requests : null, cost, records: records.length };
}

function median(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  if (sorted.length === 0) return null;
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

export function aggregate(records: UsageRecord[]) {
  const overall = summarize(records);
  const days = new Map<string, UsageRecord[]>();
  const services = new Map<string, UsageRecord[]>();
  for (const record of records) {
    days.set(record.date, [...(days.get(record.date) ?? []), record]);
    services.set(record.service, [...(services.get(record.service) ?? []), record]);
  }
  const daily = [...days.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([date, rows]) => ({ date, ...summarize(rows) }));
  const byService = [...services.entries()].map(([service, rows]) => {
    const metrics = summarize(rows);
    const latencies = rows.flatMap((row) => row.p95_ms === null ? [] : [row.p95_ms]);
    const latency = median(latencies);
    return { service, ...metrics, p95: latency, regions: [...new Set(rows.map((row) => row.region))] };
  }).sort((a, b) => b.requests - a.requests);
  return { ...overall, daily, services: byService };
}

export function createAlerts(records: UsageRecord[]) {
  const alerts: { severity: 'critical' | 'warning'; service: string; title: string; detail: string }[] = [];
  const summary = aggregate(records);
  for (const service of summary.services) {
    if (service.errorRate !== null && service.errorRate >= 0.015) alerts.push({ severity: 'critical', service: service.service, title: 'Elevated error rate', detail: `${(service.errorRate * 100).toFixed(2)}% of requests failed` });
    const byDate = new Map<string, number>();
    for (const record of records) {
      if (record.service !== service.service || record.p95_ms === null) continue;
      byDate.set(record.date, Math.max(byDate.get(record.date) ?? 0, record.p95_ms));
    }
    const spike = [...byDate.entries()].map(([date, p95]) => ({ date, p95 })).filter((day) => day.p95 >= 1000).sort((a, b) => b.p95 - a.p95)[0];
    if (spike) alerts.push({ severity: 'warning', service: service.service, title: 'High latency', detail: `Recorded p95 reached ${Math.round(spike.p95).toLocaleString()} ms on ${spike.date}` });
  }
  return alerts;
}
