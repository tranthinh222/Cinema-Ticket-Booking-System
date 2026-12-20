const DAY_MS = 86_400_000;

export function vietnamToday(now = new Date()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Ho_Chi_Minh", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(now).map(({ type, value }) => [type, value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

export function shiftDay(iso, days) {
  return new Date(Date.parse(`${iso}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

export function dayCount(from, to) {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS) + 1;
}

export function displayDay(iso) {
  const [year, month, day] = iso.split("-");
  return `${day}/${month}/${year}`;
}

export function parseDisplayDay(value) {
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value.trim());
  if (!match) return null;
  const iso = `${match[3]}-${match[2]}-${match[1]}`;
  const date = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === iso ? iso : null;
}

export function presetDates(preset, today = vietnamToday()) {
  if (preset === "today") return { from: today, to: today };
  if (preset === "week") return { from: shiftDay(today, -6), to: today };
  if (preset === "month30") return { from: shiftDay(today, -29), to: today };
  if (preset === "thisMonth") return { from: `${today.slice(0, 7)}-01`, to: today };
  const first = `${today.slice(0, 7)}-01`;
  const lastMonth = shiftDay(first, -1);
  return { from: `${lastMonth.slice(0, 7)}-01`, to: lastMonth };
}

export function chartRows(byDay, from, to, groupBy = "day") {
  const daily = new Map(byDay.map((row) => [row.day, row]));
  const groups = new Map();
  for (let day = from; day <= to; day = shiftDay(day, 1)) {
    const date = new Date(`${day}T00:00:00Z`);
    const key = groupBy === "month" ? `${day.slice(0, 7)}-01`
      : groupBy === "week" ? shiftDay(day, -((date.getUTCDay() + 6) % 7)) : day;
    if (!groups.has(key)) groups.set(key, { day: key, revenue: 0, tickets: 0, capacity: 0 });
    const row = daily.get(day);
    if (row) {
      const group = groups.get(key);
      group.revenue += row.revenue;
      group.tickets += row.tickets;
      group.capacity += row.capacity;
    }
  }
  return [...groups.values()].map((row) => ({ ...row,
    occupancyPercent: row.capacity ? Math.round(row.tickets * 10_000 / row.capacity) / 100 : 0,
  }));
}
