import express from 'express';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { aggregate, createAlerts, filterRecords, loadDataset, validateFilters, type Filters } from './data.js';

const app = express();
const port = Number(process.env.PORT ?? 3001);
const webRoot = resolve(process.cwd(), 'dist');
app.use(express.json());

let dataset;
try { dataset = loadDataset(); }
catch (error) { console.error(error); process.exit(1); }

function queryFilters(req: express.Request, res: express.Response): Filters | null {
  const parsed = validateFilters(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid filters', details: parsed.error.issues.map((issue) => ({ field: issue.path.join('.'), message: issue.message })) });
    return null;
  }
  const service = parsed.data.service?.toLowerCase();
  return { service: service === 'all' ? undefined : service, from: parsed.data.from, to: parsed.data.to };
}

app.get('/api/health', (_req, res) => res.json({ status: 'ok' }));
app.get('/api/usage', (req, res) => {
  const filters = queryFilters(req, res);
  if (!filters) return;
  const records = filterRecords(dataset.records, filters);
  res.json({ records, warnings: dataset.warnings });
});
app.get('/api/summary', (req, res) => {
  const filters = queryFilters(req, res);
  if (!filters) return;
  const records = filterRecords(dataset.records, filters);
  const summary = aggregate(records);
  res.json({ ...summary, warnings: dataset.warnings, alerts: createAlerts(records) });
});
app.get('/api/services', (req, res) => {
  const filters = queryFilters(req, res);
  if (!filters) return;
  const records = filterRecords(dataset.records, filters);
  res.json({ services: aggregate(records).services, warnings: dataset.warnings });
});
app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found' }));
if (existsSync(webRoot)) {
  app.use(express.static(webRoot));
  app.get('*', (_req, res, next) => {
    res.sendFile(resolve(webRoot, 'index.html'), (error) => { if (error) next(error); });
  });
}
app.use((_req, res) => res.status(404).json({ error: 'Not found' }));
app.use((error: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error(error);
  res.status(500).json({ error: 'Internal server error' });
});

app.listen(port, '0.0.0.0', () => console.log(`Service operations app listening on http://0.0.0.0:${port}`));
