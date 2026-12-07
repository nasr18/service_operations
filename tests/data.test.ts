import { describe, expect, it } from 'vitest';
import { aggregate, createAlerts, filterRecords, normalizeRecords, validateFilters } from '../server/data.js';

const base = { date: '2026-10-01', service: ' API ', region: 'us-east-1', requests: 100, errors: 5, p95_ms: 80, cost_usd: 10 };

describe('normalizeRecords', () => {
  it('normalizes identifiers, removes exact raw duplicates, and tracks quality warnings', () => {
    const reorderedDuplicate = { cost_usd: 10, p95_ms: 80, errors: 5, requests: 100, region: 'us-east-1', service: ' API ', date: '2026-10-01' };
    const result = normalizeRecords([base, reorderedDuplicate, { ...base, date: '2026-10-02', service: 'Payments-API', p95_ms: null }, { ...base, date: '2026-10-03', cost_usd: -3 }]);
    expect(result.records).toHaveLength(3);
    expect(result.records[0].service).toBe('api');
    expect(result.records[0].region).toBe('us-east-1');
    expect(result.records[1].service).toBe('payments-api');
    expect(result.warnings).toEqual({ invalidRecords: 0, exactDuplicates: 1, normalizedServices: 3, negativeCosts: 1, missingLatency: 1 });
  });

  it('keeps records with an omitted latency and normalizes it to null', () => {
    const { records, warnings } = normalizeRecords([{ ...base, p95_ms: undefined }]);
    expect(records).toHaveLength(1);
    expect(records[0].p95_ms).toBeNull();
    expect(warnings.missingLatency).toBe(1);
  });

  it('does not collapse distinct raw records just because service casing differs', () => {
    const result = normalizeRecords([{ ...base, service: 'api' }, { ...base, service: ' API ' }]);
    expect(result.records).toHaveLength(2);
    expect(result.records.map((record) => record.service)).toEqual(['api', 'api']);
    expect(result.warnings.exactDuplicates).toBe(0);
    expect(result.warnings.normalizedServices).toBe(1);
  });

  it('skips invalid dates, fractional counts, and errors greater than requests', () => {
    const result = normalizeRecords([
      { ...base, date: '2026-02-30' },
      { ...base, requests: 1.5 },
      { ...base, requests: 3, errors: 4 },
    ]);
    expect(result.records).toEqual([]);
    expect(result.warnings.invalidRecords).toBe(3);
  });
});

describe('aggregate and filters', () => {
  it('weights errors by requests, excludes negative costs, and computes a median recorded p95', () => {
    const { records } = normalizeRecords([
      { ...base, service: 'alpha', requests: 100, errors: 10, cost_usd: 12, p95_ms: 100 },
      { ...base, service: 'alpha', requests: 300, errors: 3, cost_usd: -7, p95_ms: null, date: '2026-10-02' },
      { ...base, service: 'alpha', requests: 200, errors: 2, cost_usd: 4, p95_ms: 200, date: '2026-10-03' },
    ]);
    const result = aggregate(records);
    expect(result.requests).toBe(600);
    expect(result.errors).toBe(15);
    expect(result.errorRate).toBe(15 / 600);
    expect(result.cost).toBe(16);
    expect(result.services[0].p95).toBe(150);
  });

  it('returns null error rates when there are no requests', () => {
    const { records } = normalizeRecords([{ ...base, requests: 0, errors: 0 }]);
    expect(aggregate(records).errorRate).toBeNull();
    expect(aggregate([]).errorRate).toBeNull();
  });

  it('filters by normalized service and inclusive date bounds', () => {
    const { records } = normalizeRecords([
      { ...base, service: 'Payments-API' },
      { ...base, service: 'payments-api', date: '2026-10-02' },
      { ...base, service: 'auth-api', date: '2026-10-02' },
    ]);
    expect(filterRecords(records, { service: ' PAYMENTS-API ', from: '2026-10-02', to: '2026-10-02' })).toHaveLength(1);
  });

  it('rejects impossible, repeated, and reversed filter inputs', () => {
    expect(validateFilters({ from: '2026-02-30' }).success).toBe(false);
    expect(validateFilters({ from: '2026-10-05', to: '2026-10-01' }).success).toBe(false);
    expect(validateFilters({ service: ['search', 'auth-api'] }).success).toBe(false);
  });
});

describe('createAlerts', () => {
  it('detects a daily latency spike even when the period median stays below threshold', () => {
    const { records } = normalizeRecords([
      { ...base, service: 'search', p95_ms: 200 },
      { ...base, service: 'search', date: '2026-10-02', p95_ms: 1_200 },
      { ...base, service: 'search', date: '2026-10-03', p95_ms: 300 },
    ]);
    expect(aggregate(records).services[0].p95).toBe(300);
    expect(createAlerts(records)).toContainEqual(expect.objectContaining({ severity: 'warning', service: 'search', detail: expect.stringContaining('2026-10-02') }));
  });

  it('does not create alerts for an empty selection', () => {
    expect(createAlerts([])).toEqual([]);
  });

  it('uses the weighted service error rate for critical alerts', () => {
    const { records } = normalizeRecords([
      { ...base, service: 'checkout', requests: 100, errors: 20 },
      { ...base, service: 'checkout', date: '2026-10-02', requests: 900, errors: 0 },
    ]);
    expect(createAlerts(records)).toContainEqual(expect.objectContaining({ severity: 'critical', service: 'checkout' }));
  });
});
