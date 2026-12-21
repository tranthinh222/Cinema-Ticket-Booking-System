import { Bar, BarChart, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { displayDay } from "@/lib/report-utils";

const number = new Intl.NumberFormat("vi-VN");
const money = (value) => `${number.format(value)} VNĐ`;

function axisMoney(value) {
  if (value === 0) return "0";
  if (value >= 1_000_000) return `${number.format(value / 1_000_000)} tr`;
  if (value >= 1_000) return `${number.format(value / 1_000)}k`;
  return number.format(value);
}

function upperDomain(max) {
  if (!max) return 1;
  const step = 10 ** Math.floor(Math.log10(max));
  return Math.ceil(max * 1.15 / step) * step;
}

function chartLabel(day, groupBy) {
  return groupBy === "month" ? `${day.slice(5, 7)}/${day.slice(0, 4)}` : `${groupBy === "week" ? "Tuần từ " : ""}${displayDay(day)}`;
}

function RevenueChart({ rows, groupBy }) {
  return <section aria-labelledby="daily-revenue" className="rounded-xl border bg-card p-4 sm:p-5">
    <h2 id="daily-revenue" className="text-lg font-semibold">Doanh thu và lấp đầy theo thời gian</h2>
    <p className="mb-3 text-sm text-muted-foreground">Cột: doanh thu (VNĐ). Đường: lấp đầy (%). Ngày không có suất chiếu được hiển thị bằng 0.</p>
    <div className="h-72" role="img" aria-label="Biểu đồ doanh thu và tỉ lệ lấp đầy; số liệu chi tiết có trong bảng theo ngày">
      <ResponsiveContainer width="100%" height="100%"><ComposedChart data={rows} margin={{ top: 12, right: 4, left: 0 }}>
        <CartesianGrid vertical={false} strokeDasharray="3 3" />
        <XAxis dataKey="day" tickFormatter={(value) => chartLabel(value, groupBy)} minTickGap={40} />
        <YAxis yAxisId="money" width={58} domain={[0, upperDomain]} tickFormatter={axisMoney} allowDecimals={false} />
        <YAxis yAxisId="percent" orientation="right" width={38} domain={[0, 100]} ticks={[0, 25, 50, 75, 100]} tickFormatter={(value) => `${value}%`} />
        <Tooltip labelFormatter={(value) => chartLabel(value, groupBy)} formatter={(value, name) => [name === "Doanh thu" ? money(value) : `${number.format(value)}%`, name]} />
        <Legend />
        <Bar yAxisId="money" dataKey="revenue" name="Doanh thu" fill="var(--primary)" maxBarSize={48} radius={[4, 4, 0, 0]} />
        <Line yAxisId="percent" dataKey="occupancyPercent" name="Lấp đầy" stroke="var(--chart-2)" strokeWidth={2} strokeDasharray="5 3" dot={rows.length <= 60 ? { r: 2 } : false} />
      </ComposedChart></ResponsiveContainer>
    </div>
  </section>;
}

function TopChart({ title, rows }) {
  if (!rows.length) return null;
  const top = [...rows].sort((a, b) => b.revenue - a.revenue).slice(0, 5);
  return <section className="min-w-0 rounded-xl border bg-card p-4 sm:p-5">
    <h2 className="text-lg font-semibold">{title}</h2><p className="text-sm text-muted-foreground">Top 5 theo doanh thu giao dịch thành công</p>
    <div className="mt-3 h-64" role="img" aria-label={`${title}; số liệu chi tiết có trong bảng tương ứng`}>
      <ResponsiveContainer width="100%" height="100%"><BarChart data={top} layout="vertical" margin={{ right: 10, left: 0 }}>
        <CartesianGrid horizontal={false} strokeDasharray="3 3" />
        <XAxis type="number" tickFormatter={axisMoney} domain={[0, upperDomain]} />
        <YAxis type="category" dataKey="name" width={100} tickFormatter={(value) => value.length > 14 ? `${value.slice(0, 13)}…` : value} />
        <Tooltip formatter={(value) => [money(value), "Doanh thu"]} />
        <Bar dataKey="revenue" name="Doanh thu" fill="var(--primary)" maxBarSize={24} radius={[0, 4, 4, 0]} />
      </BarChart></ResponsiveContainer>
    </div>
  </section>;
}

export default function SalesCharts({ dailyRows, movieRows, cinemaRows, groupBy }) {
  return <>
    <RevenueChart rows={dailyRows} groupBy={groupBy} />
    <div className="grid gap-3 xl:grid-cols-2"><TopChart title="Top phim" rows={movieRows} /><TopChart title="Top rạp" rows={cinemaRows} /></div>
  </>;
}
