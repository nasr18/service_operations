# Service Operations Dashboard

A compact full-stack dashboard for exploring the included service usage dataset. It uses React, Vite, TypeScript, Tailwind CSS, Recharts, Express, Zod v4, Vitest, and pnpm. No database is used.

## Run it

Install dependencies and start both the API and Vite development server with:

```sh
pnpm install && pnpm dev
```

Open the Vite URL printed in the terminal (normally `http://localhost:5173`). The API runs on port 3001 and Vite proxies `/api` requests to it. To build the frontend, run `pnpm build`; to run tests, run `pnpm test`.

## Architecture

- `server/data.ts` owns the Zod record schema, file loading, normalization, filtering, quality warnings, aggregation, and alert rules. Counts must be nonnegative integers and errors cannot exceed requests. A missing or null latency is preserved as unavailable without dropping the rest of the record.
- `server/index.ts` exposes the processed data through `GET /api/usage`, `GET /api/summary`, and `GET /api/services`; `/api/health` is a small health check.
- API data routes accept optional `service`, `from`, and `to` query parameters. Date bounds are inclusive and use real `YYYY-MM-DD` dates; malformed or reversed ranges return HTTP 400.
- `src/App.tsx` renders summary cards, a daily usage/error chart, the service comparison table, filters, and data-driven alerts. API payloads are validated before rendering. Styling lives in `src/styles.css`.
- `tests/data.test.ts` covers normalization, invalid records, weighted aggregation, missing latency, negative cost handling, date filtering, and alert thresholds.

## Data-quality decisions

- Records are validated with a strict Zod schema. Invalid records are skipped and counted in warnings.
- Service IDs are trimmed and lowercased so values such as `Payments-API` map to `payments-api`; normalization changes are counted.
- Exact duplicate raw records are dropped using a key-order-independent identity. Rows sharing a date/service/region key are not merged; distinct records are preserved because the dataset can contain multiple distinct observations for the same key.
- Negative costs remain visible in raw usage but are excluded from all cost totals. Their count is surfaced as a warning.
- Missing `p95_ms` values remain `null`; they do not contribute to service latency summaries. The table shows the median of available recorded p95 values, not a true aggregate p95. High-latency alerts check each service-day, so a spike is not hidden by the period median.
- Error rate is weighted: total errors divided by total requests, never the average of row percentages.
- Alerts are generated from the selected period and service data: weighted service error rates at or above 1.5% are critical, and any recorded service-day p95 at or above 1,000 ms is a warning.

## Limitations

The dataset is loaded from the local JSON file when the API starts; changes require an API restart. The date range defaults to the dates in the supplied dataset. Alert thresholds are simple demonstration defaults, not configurable SLOs. The API binds to localhost and is intended for local use. There is no authentication, persistence, or live telemetry connection. `pnpm start` starts only the API; use `pnpm dev` to run the complete dashboard.
