import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

type ChartPoint = { label: string; requests: number; errorPercent: number | null };

export default function UsageChart({ data }: { data: ChartPoint[] }) {
  return <ResponsiveContainer width="100%" height="100%"><AreaChart data={data} margin={{ top: 10, right: 8, left: 0, bottom: 0 }}>
    <defs><linearGradient id="requestsFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#4a7cf7" stopOpacity={0.16} /><stop offset="95%" stopColor="#4a7cf7" stopOpacity={0.01} /></linearGradient></defs>
    <CartesianGrid stroke="#edf0f4" vertical={false} />
    <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fill: '#939baa', fontSize: 11 }} interval={4} dy={10} />
    <YAxis yAxisId="left" tickLine={false} axisLine={false} tick={{ fill: '#939baa', fontSize: 11 }} tickFormatter={(value: number) => `${Math.round(value / 1000)}k`} width={43} />
    <YAxis yAxisId="right" orientation="right" tickLine={false} axisLine={false} tick={{ fill: '#939baa', fontSize: 11 }} tickFormatter={(value: number) => `${value}%`} width={38} />
    <Tooltip content={<ChartTooltip />} />
    <Area yAxisId="left" type="monotone" dataKey="requests" stroke="#4b7df5" strokeWidth={2.5} fill="url(#requestsFill)" activeDot={{ r: 4 }} />
    <Area yAxisId="right" type="monotone" dataKey="errorPercent" stroke="#efa64e" strokeWidth={2} fill="none" activeDot={{ r: 4 }} />
  </AreaChart></ResponsiveContainer>;
}

function ChartTooltip({ active, payload, label }: { active?: boolean; payload?: { dataKey: string; value: number | null }[]; label?: string }) {
  if (!active || !payload?.length) return null;
  const requests = payload.find((item) => item.dataKey === 'requests')?.value;
  const errors = payload.find((item) => item.dataKey === 'errorPercent')?.value;
  return <div className="chart-tooltip"><strong>{label}</strong>{typeof requests === 'number' && <span><i className="legend-requests" />{new Intl.NumberFormat('en-US').format(Math.round(requests))} requests</span>}{typeof errors === 'number' && <span><i className="legend-errors" />{errors.toFixed(2)}% error rate</span>}</div>;
}
