import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { formatVietnamDateTime, formatVnd } from "@/lib/formatters";
import { useSession } from "@/lib/session";
import { bookingSource, useBookings } from "./booking-data";

const statuses = {
  pending: "Chờ thanh toán",
  confirmed: "Đã xác nhận",
  cancelled: "Đã hủy",
  expired: "Hết hạn",
  refunded: "Đã hoàn tiền",
};
const initialQuery = { code: "", status: "", cinema: "", page: 1, pageSize: 20 };
const field = "h-11 w-full rounded-lg border border-input bg-background px-3";

function BookingFilters({ disabled, cinemas, onSubmit }) {
  return (
    <form onSubmit={(event) => {
      event.preventDefault();
      const data = new FormData(event.currentTarget);
      onSubmit({
        code: String(data.get("code")).trim(),
        status: data.get("status"),
        cinema: data.get("cinema") ?? "",
      });
    }}>
      <fieldset disabled={disabled} className="flex min-w-0 flex-wrap items-end gap-3 rounded-xl border bg-card p-4">
        <label className="grid min-w-40 flex-1 gap-1 text-sm font-medium">
          Mã đặt chỗ
          <input name="code" type="search" className={field} />
        </label>
        <label className="grid min-w-40 flex-1 gap-1 text-sm font-medium">
          Trạng thái
          <select name="status" className={field}>
            <option value="">Tất cả</option>
            {Object.entries(statuses).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        {cinemas && (
          <label className="grid min-w-40 flex-1 gap-1 text-sm font-medium">
            Cụm rạp
            <select name="cinema" className={field}>
              <option value="">Tất cả</option>
              {cinemas.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
            </select>
          </label>
        )}
        <Button type="submit" className="w-full sm:w-auto">Áp dụng bộ lọc</Button>
        <Button type="reset" variant="outline" className="w-full sm:w-auto" onClick={() => onSubmit({})}>Xóa bộ lọc</Button>
      </fieldset>
    </form>
  );
}

function BookingTable({ rows }) {
  return (
    <div role="region" aria-label="Bảng đặt chỗ, có thể cuộn ngang" tabIndex={0}
      className="overflow-x-auto rounded-xl border bg-card focus-visible:outline-ring">
      <table className="w-full min-w-[40rem] text-left text-sm">
        <caption className="sr-only">Danh sách đặt chỗ</caption>
        <thead className="border-b bg-muted/50">
          <tr>{["Mã đặt chỗ", "Cụm rạp", "Ngày đặt", "Trạng thái", "Tổng tiền"].map(label =>
            <th key={label} scope="col" className="px-4 py-3 font-semibold">{label}</th>,
          )}</tr>
        </thead>
        <tbody className="divide-y">
          {rows.map(booking => (
            <tr key={booking.code}>
              <th scope="row" className="px-4 py-3 font-medium">{booking.code}</th>
              <td className="px-4 py-3">{booking.cinemaName ?? "—"}</td>
              <td className="whitespace-nowrap px-4 py-3">{formatVietnamDateTime(booking.createdAt)}</td>
              <td className="px-4 py-3">{Object.hasOwn(statuses, booking.status) ? statuses[booking.status] : "Chưa xác định"}</td>
              <td className="whitespace-nowrap px-4 py-3 font-medium tabular-nums">{formatVnd(booking.totalAmount)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function BookingWorkspace({ viewer, source }) {
  const [query, setQuery] = useState(initialQuery);
  const bookings = useBookings(source, viewer, query);
  const cinemas = viewer.role === "admin" ? source?.cinemas ?? [] : null;

  function changePage(page) {
    setQuery(current => ({ ...current, page }));
  }

  return (
    <section className="mt-4 space-y-4">
      <h1 className="text-3xl font-bold tracking-tight">Quản lý đặt chỗ</h1>
      {viewer.role === "manager" && <p className="text-sm text-muted-foreground">Phạm vi xem là cụm rạp được phân công.</p>}
      <BookingFilters disabled={!source} cinemas={cinemas}
        onSubmit={(filters) => setQuery({ ...initialQuery, ...filters })} />
      {!source ? (
        <Empty className="border bg-card">
          <EmptyTitle>Chưa kết nối dữ liệu đặt chỗ</EmptyTitle>
          <EmptyDescription>Danh sách và bộ lọc sẽ hoạt động khi API quản lý đặt chỗ sẵn sàng.</EmptyDescription>
        </Empty>
      ) : bookings.isPending ? (
        <div role="status" className="space-y-3">
          <span>Đang tải danh sách đặt chỗ…</span>
          <Skeleton className="h-28" aria-hidden="true" />
        </div>
      ) : bookings.isError ? (
        <div className="space-y-3 rounded-xl border bg-card p-4">
          <p role="alert">{bookings.error.status === 403 ? "Bạn không có quyền xem danh sách đặt chỗ." : "Không thể tải danh sách đặt chỗ."}</p>
          {bookings.error.status !== 403 && <Button variant="outline" onClick={() => bookings.refetch()}>Thử lại</Button>}
        </div>
      ) : (
        <>
          {bookings.data.rows.length > 0 ? <BookingTable rows={bookings.data.rows} /> : (
            <Empty className="border bg-card">
              <EmptyTitle>{query.code || query.status || query.cinema ? "Không có đặt chỗ phù hợp" : "Chưa có đặt chỗ"}</EmptyTitle>
            </Empty>
          )}
          {(bookings.data.totalPages > 1 || query.page > 1) && (
            <nav aria-label="Phân trang đặt chỗ" className="flex flex-wrap items-center justify-end gap-2">
              <Button variant="outline" disabled={query.page === 1} onClick={() => changePage(query.page - 1)}>Trang trước</Button>
              <span role="status" className="text-sm">Trang {query.page} / {Math.max(1, bookings.data.totalPages)}</span>
              <Button variant="outline" disabled={query.page >= bookings.data.totalPages} onClick={() => changePage(query.page + 1)}>Trang sau</Button>
            </nav>
          )}
        </>
      )}
    </section>
  );
}

export function Component() {
  const { user } = useSession();
  return <BookingWorkspace viewer={user} source={bookingSource} />;
}
