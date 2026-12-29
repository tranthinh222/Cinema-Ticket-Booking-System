import { useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyTitle } from "@/components/ui/empty";
import { Pager } from "@/components/ui/pager";
import { formatVietnamDateTime, formatVnd } from "@/lib/formatters";
import { useSession } from "@/lib/session";
import { bookingSource, useBookingCinemas, useBookings } from "./booking-data";
import { BookingDetail } from "./booking-detail";
import { BookingError, BookingLoading } from "./booking-feedback";
import { BookingStatusBadge } from "./booking-status-badge";
import { SelectField } from "@/components/ui/select-field";

const statuses = {
  pending: "Đang chờ",
  confirmed: "Đã xác nhận",
  cancelled: "Đã hủy",
  expired: "Hết hạn",
};
const initialQuery = { code: "", status: "", refund: "", cinema: "", page: 1, pageSize: 20 };
const field = "h-11 w-full rounded-lg border border-input bg-background px-3";

const CODE_SEARCH_DELAY_MS = 400;

function readFilters(form) {
  const data = new FormData(form);
  return {
    code: String(data.get("code")).trim(),
    status: data.get("status"),
    refund: data.get("refund") ?? "",
    cinema: data.get("cinema") ?? "",
  };
}

// The list follows the filters as they change, like the other admin lists; the
// button still applies at once (Enter in the code box does the same).
function BookingFilters({ cinemaQuery, onSubmit }) {
  const statusId = useId();
  const cinemaId = useId();
  const refundId = useId();
  const form = useRef(null);
  const typing = useRef(0);
  useEffect(() => () => window.clearTimeout(typing.current), []);
  function applyNow() {
    window.clearTimeout(typing.current);
    onSubmit(readFilters(form.current));
  }
  return (
    <form ref={form} onSubmit={(event) => {
      event.preventDefault();
      applyNow();
    }} onChange={(event) => {
      if (event.target.name === "code") {
        window.clearTimeout(typing.current);
        typing.current = window.setTimeout(applyNow, CODE_SEARCH_DELAY_MS);
      } else applyNow();
    }}>
      <fieldset className="flex min-w-0 flex-wrap items-end gap-3 rounded-xl border bg-card p-4">
        <label className="grid min-w-40 flex-1 gap-1 text-sm font-medium">
          Mã đặt chỗ
          <input name="code" type="search" placeholder="Nhập mã đặt chỗ" className={field} />
        </label>
        <div className="grid min-w-40 flex-1 gap-1 text-sm font-medium">
          <label htmlFor={statusId}>Trạng thái</label>
          <SelectField id={statusId} name="status" className={field}>
            <option value="">Tất cả</option>
            {Object.entries(statuses).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </SelectField>
        </div>
        <div className="grid min-w-40 flex-1 gap-1 text-sm font-medium">
          <label htmlFor={refundId}>Hoàn tiền</label>
          <SelectField id={refundId} name="refund" className={field}>
            <option value="">Tất cả</option>
            <option value="pending">Chờ hoàn tiền</option>
            <option value="completed">Đã hoàn tiền</option>
          </SelectField>
        </div>
        {cinemaQuery && (
          <div className="grid min-w-40 flex-1 gap-1 text-sm font-medium">
            <label htmlFor={cinemaId}>Cụm rạp</label>
            <SelectField id={cinemaId} name="cinema" className={field} disabled={!cinemaQuery.data}>
              <option value="">Tất cả</option>
              {cinemaQuery.data?.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
            </SelectField>
          </div>
        )}
        <Button type="submit" className="w-full sm:w-auto">Áp dụng bộ lọc</Button>
        <Button type="reset" variant="outline" className="w-full sm:w-auto" onClick={() => { window.clearTimeout(typing.current); onSubmit({}); }}>Xóa bộ lọc</Button>
        {cinemaQuery?.isPending && <p role="status" className="basis-full text-sm text-muted-foreground">Đang tải danh mục rạp…</p>}
        {cinemaQuery?.isError && (
          <div className="flex basis-full flex-wrap items-center gap-2 text-sm">
            <p role="alert">Không thể tải danh mục rạp.</p>
            <Button type="button" variant="outline" onClick={() => cinemaQuery.refetch()}>Tải lại danh mục rạp</Button>
          </div>
        )}
      </fieldset>
    </form>
  );
}

function BookingTable({ rows, source, viewer }) {
  return (
    <div role="region" aria-label="Bảng đặt chỗ, có thể cuộn ngang" tabIndex={0}
      className="overflow-x-auto rounded-xl border bg-card focus-visible:outline-2 focus-visible:outline-ring">
      <table className="w-full min-w-[48rem] text-left text-sm">
        <caption className="sr-only">Danh sách đặt chỗ</caption>
        <thead className="border-b bg-muted/50">
          <tr>{["Mã đặt chỗ", "Cụm rạp", "Ngày đặt", "Trạng thái", "Tổng tiền", "Chi tiết"].map(label =>
            <th key={label} scope="col" className="px-4 py-3 font-semibold">{label}</th>,
          )}</tr>
        </thead>
        <tbody className="divide-y">
          {rows.map(booking => (
            <tr key={booking.id}>
              <th scope="row" className="px-4 py-3 font-medium">{booking.code}</th>
              <td className="px-4 py-3">{booking.cinemaName ?? "—"}</td>
              <td className="whitespace-nowrap px-4 py-3">{formatVietnamDateTime(booking.createdAt)}</td>
              <td className="px-4 py-3">
                <div className="flex flex-wrap items-center gap-2">
                  <BookingStatusBadge status={booking.status} label={statuses[booking.status]} />
                  {booking.refundPending && <BookingStatusBadge status="pending" label="Chờ hoàn tiền" />}
                </div>
              </td>
              <td className="whitespace-nowrap px-4 py-3 font-medium tabular-nums">{formatVnd(booking.totalAmount)}</td>
              <td className="px-4 py-3">
                <BookingDetail booking={booking} statusLabels={statuses} source={source} viewer={viewer} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function BookingWorkspace({ viewer, source = bookingSource }) {
  const [query, setQuery] = useState(initialQuery);
  const [previousTotalPages, setPreviousTotalPages] = useState(0);
  const heading = useRef(null);
  const pager = useRef(null);
  const bookings = useBookings(source, viewer, query);
  const cinemas = useBookingCinemas(source, viewer);
  const totalPages = Math.max(1, bookings.data?.totalPages ?? previousTotalPages);
  const showPager = totalPages > 1 || query.page > 1 || previousTotalPages > 1;
  const emptyMessage = query.code || query.status || query.refund || query.cinema ? "Không có đặt chỗ phù hợp" : "Chưa có đặt chỗ";
  const isEmpty = bookings.isSuccess && bookings.data.rows.length === 0;

  function changePage(page) {
    setPreviousTotalPages(totalPages);
    pager.current?.focus();
    setQuery(current => ({ ...current, page }));
  }

  function retryList() {
    (pager.current ?? heading.current)?.focus();
    bookings.refetch();
  }

  return (
    <section className="mt-4 space-y-4">
      <title>Quản lý đặt chỗ | StarReel Quản trị</title>
      <h1 ref={heading} tabIndex={-1} className="text-3xl font-bold tracking-tight">Quản lý đặt chỗ</h1>
      {viewer.role === "manager" && <p className="text-sm text-muted-foreground">Phạm vi xem là cụm rạp được phân công.</p>}
      <BookingFilters cinemaQuery={viewer.role === "admin" ? cinemas : null}
        onSubmit={(filters) => {
          setPreviousTotalPages(0);
          setQuery({ ...initialQuery, ...filters });
        }} />
      <Pager ref={pager} label="Phân trang đặt chỗ" page={query.page} totalPages={totalPages} force={showPager}
        pending={bookings.isPending} error={bookings.isError} onChange={changePage} />
      <span role="status" className="sr-only">{isEmpty ? "Số kết quả đặt chỗ: 0." : ""}</span>
      {bookings.isPending ? (
        <BookingLoading>Đang tải danh sách đặt chỗ…</BookingLoading>
      ) : bookings.isError ? (
        <BookingError error={bookings.error} onRetry={retryList} />
      ) : (
        <>
          {bookings.data.rows.length > 0 ? <BookingTable rows={bookings.data.rows} source={source} viewer={viewer} /> : (
            <Empty className="border bg-card">
              <EmptyTitle>{emptyMessage}</EmptyTitle>
              {(query.code || query.status || query.refund || query.cinema) && <EmptyDescription>Hãy kiểm tra mã đặt chỗ hoặc thay đổi bộ lọc.</EmptyDescription>}
            </Empty>
          )}
        </>
      )}
    </section>
  );
}

export function Component() {
  const { user } = useSession();
  return <BookingWorkspace viewer={user} />;
}
