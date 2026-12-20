import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Bar, BarChart, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { DatePickerField } from "@/components/admin/date-picker-field";
import { api } from "@/lib/api-client";
import { chartRows, dayCount, displayDay, parseDisplayDay, presetDates, shiftDay } from "@/lib/report-utils";
import { useSession } from "@/lib/session";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

const fieldClass = "min-h-11 w-full rounded-lg border border-input bg-card px-3 text-sm";
const number = new Intl.NumberFormat("vi-VN");
const money = (value) => `${number.format(value)} VNĐ`;
const presets = [["today", "Hôm nay"], ["week", "7 ngày"], ["month30", "30 ngày"], ["thisMonth", "Tháng này"], ["lastMonth", "Tháng trước"]];
const tabs = [{ key: "byDay", label: "Theo ngày", name: "Ngày chiếu" }, { key: "byMovie", label: "Theo phim", name: "Phim" }, { key: "byCinema", label: "Theo rạp", name: "Rạp" }];

function reportPath({ from, to, movieId, cinemaId }) {
  const params = new URLSearchParams({ from, to });
  if (movieId) params.set("movie_id", movieId);
  if (cinemaId) params.set("cinema_id", cinemaId);
  return `/reports/sales?${params}`;
}

function draftOf(filters) {
  return { ...filters, from: displayDay(filters.from), to: displayDay(filters.to) };
}

function previousPeriod(filters) {
  const length = dayCount(filters.from, filters.to);
  return { ...filters, from: shiftDay(filters.from, -length), to: shiftDay(filters.from, -1) };
}

function comparison(current, previous, points = false) {
  if (previous == null) return "Đang tải kỳ trước…";
  if (previous === 0) return current === 0 ? "Không đổi so với kỳ trước" : "Kỳ trước chưa có dữ liệu";
  const change = points ? current - previous : (current - previous) / previous * 100;
  if (change === 0) return "Không đổi so với kỳ trước";
  return `${change > 0 ? "▲" : "▼"} ${number.format(Math.abs(Math.round(change * 100) / 100))}${points ? " điểm %" : "%"} so với kỳ trước`;
}

function Metric({ label, value, detail, delta, percent }) {
  return <div className="min-w-0 rounded-xl border bg-card p-4 sm:p-5"><p className="text-sm text-muted-foreground">{label}</p><p className="mt-2 text-2xl font-bold tabular-nums sm:text-3xl">{value}</p>
    {percent != null && <div role="progressbar" aria-label="Tỉ lệ lấp đầy" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} className="mt-3 h-2 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary" style={{ width: `${Math.min(100, Math.max(0, percent))}%` }} /></div>}
    {detail && <p className="mt-2 text-xs text-muted-foreground">{detail}</p>}<p className="mt-2 text-xs text-muted-foreground">{delta}</p></div>;
}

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

export function Component() {
  const session = useSession();
  const [filters, setFilters] = useState(() => ({ ...presetDates("month30"), movieId: "", cinemaId: "" }));
  const [draft, setDraft] = useState(() => draftOf(filters));
  const [filterError, setFilterError] = useState("");
  const [groupBy, setGroupBy] = useState("day");
  const [activeTab, setActiveTab] = useState("byDay");
  const base = useQuery({ queryKey: ["sales-report", session?.token, filters.from, filters.to, "", ""],
    queryFn: ({ signal }) => api(reportPath({ from: filters.from, to: filters.to }), { signal, token: session.token }), enabled: Boolean(session) });
  const report = useQuery({ queryKey: ["sales-report", session?.token, filters.from, filters.to, filters.movieId, filters.cinemaId],
    queryFn: ({ signal }) => api(reportPath(filters), { signal, token: session.token }), enabled: Boolean(session) });
  const prior = previousPeriod(filters);
  const previous = useQuery({ queryKey: ["sales-report", session?.token, prior.from, prior.to, prior.movieId, prior.cinemaId],
    queryFn: ({ signal }) => api(reportPath(prior), { signal, token: session.token }), enabled: Boolean(session && report.isSuccess) });
  const data = report.data;
  const table = tabs.find((tab) => tab.key === activeTab);

  function applyPreset(preset) {
    const next = { ...filters, ...presetDates(preset), movieId: draft.movieId, cinemaId: draft.cinemaId };
    setDraft(draftOf(next));
    setFilters(next);
    setFilterError("");
  }

  function applyFilters(event) {
    event.preventDefault();
    const from = parseDisplayDay(draft.from);
    const to = parseDisplayDay(draft.to);
    if (!from || !to || from > to) {
      setFilterError("Nhập ngày theo định dạng dd/mm/yyyy; ngày bắt đầu không được sau ngày kết thúc.");
      return;
    }
    setFilterError("");
    setFilters({ from, to, movieId: draft.movieId, cinemaId: draft.cinemaId });
  }

  return <section className="mt-4 flex flex-col gap-6">
    <title>Báo cáo doanh thu | Quản trị Cinema</title>
    <header className="flex flex-wrap items-end justify-between gap-3"><div><h1 className="text-3xl font-bold tracking-tight">Báo cáo</h1><p className="mt-1 text-sm text-muted-foreground">Doanh thu theo ngày chiếu từ các giao dịch thanh toán thành công.</p></div>
      <Button type="button" variant="outline" disabled={!data} onClick={() => downloadCsv(data, filters)}>Xuất CSV</Button></header>
    <form onSubmit={applyFilters} noValidate className="space-y-4 rounded-xl border bg-card p-4">
      <div role="group" aria-label="Chọn nhanh khoảng thời gian" className="flex flex-wrap gap-2">{presets.map(([key, label]) => <Button key={key} type="button" size="sm" variant="outline" onClick={() => applyPreset(key)}>{label}</Button>)}</div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-[1fr_1fr_1fr_1fr_auto_auto] xl:items-end">
        <DatePickerField id="report-from" label="Từ ngày" value={draft.from} invalid={Boolean(filterError)} onChange={(from) => setDraft((current) => ({ ...current, from }))} />
        <DatePickerField id="report-to" label="Đến ngày" value={draft.to} invalid={Boolean(filterError)} onChange={(to) => setDraft((current) => ({ ...current, to }))} />
        <label className="flex flex-col gap-1 text-sm font-medium">Phim<select className={fieldClass} value={draft.movieId} onChange={(event) => setDraft({ ...draft, movieId: event.target.value })}><option value="">Tất cả phim</option>{base.data?.byMovie.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
        <label className="flex flex-col gap-1 text-sm font-medium">Rạp<select className={fieldClass} value={draft.cinemaId} onChange={(event) => setDraft({ ...draft, cinemaId: event.target.value })}><option value="">Tất cả rạp</option>{base.data?.byCinema.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
        <Button type="submit">Xem báo cáo</Button>
        <Button type="button" variant="outline" onClick={() => { const reset = { ...presetDates("month30"), movieId: "", cinemaId: "" }; setDraft(draftOf(reset)); setFilters(reset); setFilterError(""); }}>Đặt lại</Button>
      </div>
      {filterError && <p role="alert" className="text-sm text-destructive">{filterError}</p>}
    </form>
    {report.isPending ? <div role="status" aria-label="Đang tải báo cáo" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{[0, 1, 2].map((n) => <Skeleton key={n} className="h-28" />)}</div>
      : report.isError ? <p role="alert" className="rounded-xl border bg-card p-5">Không tải được báo cáo. <Button variant="link" onClick={() => report.refetch()}>Thử lại</Button></p>
        : <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            <Metric label="Doanh thu" value={money(data.summary.revenue)} detail="Giao dịch thanh toán thành công" delta={previous.isError ? "Không tải được kỳ trước" : comparison(data.summary.revenue, previous.data?.summary.revenue)} />
            <Metric label="Vé bán" value={number.format(data.summary.soldTickets)} detail={`${number.format(data.summary.tickets)} vé đang hiệu lực`} delta={previous.isError ? "Không tải được kỳ trước" : comparison(data.summary.soldTickets, previous.data?.summary.soldTickets)} />
            <Metric label="Tỉ lệ lấp đầy" value={`${number.format(data.summary.occupancyPercent)}%`} detail={`${number.format(data.summary.tickets)} vé / ${number.format(data.summary.capacity)} ghế`} percent={data.summary.occupancyPercent} delta={previous.isError ? "Không tải được kỳ trước" : comparison(data.summary.occupancyPercent, previous.data?.summary.occupancyPercent, true)} />
          </div>
          <details className="text-sm text-muted-foreground"><summary className="w-fit cursor-pointer rounded-sm text-foreground focus-visible:outline-2 focus-visible:outline-ring">Cách tính số liệu</summary><p className="mt-2">Doanh thu và vé bán tính từ giao dịch thanh toán thành công, theo ngày chiếu; vé bán vẫn gồm vé đã hủy sau thanh toán. Vé đang hiệu lực không gồm vé đã hủy. Lấp đầy = vé đang hiệu lực / tổng ghế của các suất chiếu trong kỳ. Kỳ trước có cùng số ngày và cùng bộ lọc phim/rạp.</p></details>
          {data.byDay.length ? <>
            <label className="flex max-w-48 flex-col gap-1 text-sm font-medium">Gộp biểu đồ theo<select className={fieldClass} value={groupBy} onChange={(event) => setGroupBy(event.target.value)}><option value="day">Ngày</option><option value="week">Tuần</option><option value="month">Tháng</option></select></label>
            <RevenueChart rows={chartRows(data.byDay, filters.from, filters.to, groupBy)} groupBy={groupBy} />
            <div className="grid gap-3 xl:grid-cols-2"><TopChart title="Top phim" rows={data.byMovie} /><TopChart title="Top rạp" rows={data.byCinema} /></div>
            <div role="group" aria-label="Chọn bảng báo cáo" className="flex flex-wrap gap-2">{tabs.map((tab) => <Button key={tab.key} type="button" variant={activeTab === tab.key ? "default" : "outline"} aria-pressed={activeTab === tab.key} onClick={() => setActiveTab(tab.key)}>{tab.label}</Button>)}</div>
            <ReportTable key={activeTab} tab={table} rows={data[activeTab]} totalRevenue={data.summary.revenue} />
          </> : <p role="status" className="rounded-xl border bg-card p-8 text-center text-muted-foreground">Không có suất chiếu trong khoảng thời gian đã chọn.</p>}
        </>}
  </section>;
}

const columns = [{ key: "name", label: "Tên" }, { key: "revenue", label: "Doanh thu" }, { key: "share", label: "% doanh thu" }, { key: "soldTickets", label: "Vé bán" }, { key: "capacity", label: "Tổng ghế" }, { key: "occupancyPercent", label: "Lấp đầy" }];

function ReportTable({ tab, rows, totalRevenue }) {
  const [sort, setSort] = useState({ key: tab.key === "byDay" ? "name" : "revenue", direction: tab.key === "byDay" ? "asc" : "desc" });
  const [visible, setVisible] = useState(10);
  const sorted = [...rows].sort((a, b) => {
    const left = sort.key === "name" ? (tab.key === "byDay" ? a.day : a.name) : sort.key === "share" ? a.revenue : a[sort.key];
    const right = sort.key === "name" ? (tab.key === "byDay" ? b.day : b.name) : sort.key === "share" ? b.revenue : b[sort.key];
    const order = typeof left === "string" ? left.localeCompare(right, "vi") : left - right;
    return (sort.direction === "asc" ? order : -order) || String(a.id ?? a.day).localeCompare(String(b.id ?? b.day));
  });
  return <section aria-labelledby="report-table-title" className="rounded-xl border bg-card">
    <h2 id="report-table-title" className="p-4 text-lg font-semibold sm:px-5">{tab.label}</h2>
    <div className="max-w-full overflow-x-auto focus-visible:outline-2 focus-visible:outline-ring" role="region" aria-label={`Bảng doanh thu ${tab.label.toLowerCase()}`} tabIndex={0}>
      <table className="w-full min-w-[55rem] table-fixed text-sm"><caption className="sr-only">Báo cáo doanh thu {tab.label.toLowerCase()}</caption>
        <colgroup><col className="w-[30%]" /><col className="w-[18%]" /><col className="w-[13%]" /><col className="w-[10%]" /><col className="w-[10%]" /><col className="w-[19%]" /></colgroup>
        <thead className="bg-muted text-muted-foreground"><tr>{columns.map((column) => <th key={column.key} scope="col" aria-sort={sort.key === column.key ? sort.direction === "asc" ? "ascending" : "descending" : undefined} className={`p-3 ${column.key === "name" ? "text-left" : "text-right"}`}>
          <button type="button" className="inline-flex min-h-8 items-center gap-1 rounded-sm text-inherit hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring" onClick={() => { setSort({ key: column.key, direction: sort.key === column.key && sort.direction === "asc" ? "desc" : "asc" }); setVisible(10); }} aria-label={`Sắp xếp theo ${column.key === "name" ? tab.name : column.label}${sort.key === column.key ? `, hiện ${sort.direction === "asc" ? "tăng dần" : "giảm dần"}` : ""}`}>
            {column.key === "name" ? tab.name : column.label}{sort.key === column.key ? <span aria-hidden="true">{sort.direction === "asc" ? "↑" : "↓"}</span> : null}
          </button>
        </th>)}</tr></thead>
        <tbody className="divide-y">{sorted.slice(0, visible).map((row) => <tr key={row.id ?? row.day}>
          <th scope="row" className="p-3 text-left font-medium break-words">{tab.key === "byDay" ? displayDay(row.day) : row.name}</th>
          <td className="p-3 text-right font-semibold tabular-nums whitespace-nowrap">{money(row.revenue)}</td>
          <td className="p-3 text-right tabular-nums">{totalRevenue ? number.format(Math.round(row.revenue * 10_000 / totalRevenue) / 100) : "0"}%</td>
          <td className="p-3 text-right tabular-nums">{number.format(row.soldTickets)}</td>
          <td className="p-3 text-right tabular-nums">{number.format(row.capacity)}</td>
          <td className="p-3 text-right tabular-nums"><span>{number.format(row.occupancyPercent)}%</span><span className="ml-auto block h-1.5 w-20 overflow-hidden rounded-full bg-muted" aria-hidden="true"><span className="block h-full rounded-full bg-primary" style={{ width: `${Math.min(100, Math.max(0, row.occupancyPercent))}%` }} /></span></td>
        </tr>)}</tbody>
      </table>
    </div>
    {visible < rows.length && <div className="p-4 text-center"><Button variant="outline" onClick={() => setVisible(visible + 10)}>Xem thêm ({rows.length - visible} còn lại)</Button></div>}
  </section>;
}

function csvCell(value) {
  const content = String(value ?? "");
  const safe = /^[\s]*[=+\-@]/.test(content) ? `'${content}` : content;
  return `"${safe.replaceAll('"', '""')}"`;
}

function downloadCsv(data, filters) {
  const lines = [["Báo cáo doanh thu", `${displayDay(filters.from)} – ${displayDay(filters.to)}`],
    ["Tổng doanh thu", data.summary.revenue], ["Vé bán", data.summary.soldTickets], ["Vé đang hiệu lực", data.summary.tickets], ["Tổng ghế", data.summary.capacity], ["Lấp đầy (%)", data.summary.occupancyPercent]];
  for (const tab of tabs) {
    lines.push([], [tab.label], [tab.name, "Doanh thu (VND)", "Vé bán", "Tổng ghế", "Lấp đầy (%)"]);
    for (const row of data[tab.key]) lines.push([tab.key === "byDay" ? displayDay(row.day) : row.name, row.revenue, row.soldTickets, row.capacity, row.occupancyPercent]);
  }
  const blob = new Blob([`\uFEFF${lines.map((line) => line.map(csvCell).join(",")).join("\r\n")}`], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `bao-cao-${filters.from}-${filters.to}.csv`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}
