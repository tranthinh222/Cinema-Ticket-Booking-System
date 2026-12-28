import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api-client";
import { sessionRequest } from "@/lib/session";

function toBooking(row) {
  return {
    id: row.id,
    code: row.code,
    cinemaName: row.cinema.name,
    createdAt: row.created_at,
    status: row.status,
    totalAmount: row.total_amount,
    refundPending: row.refund_pending,
  };
}

export const bookingSource = {
  async list(query, { signal, role }) {
    const params = new URLSearchParams({ page: query.page, limit: query.pageSize });
    const code = query.code.trim();
    if (code) params.set("code", code);
    if (query.status) params.set("status", query.status);
    if (query.refund) params.set("refund", query.refund);
    if (role === "admin" && query.cinema) params.set("cinema_id", query.cinema);

    const { data, pagination } = await sessionRequest(`/admin/bookings?${params}`, { signal });
    return { rows: data.map(toBooking), totalPages: pagination.totalPages };
  },

  async detail(id, { signal }) {
    const row = await sessionRequest(`/admin/bookings/${id}`, { signal });
    return {
      ...toBooking(row),
      showtime: {
        startsAt: row.showtime.starts_at,
        format: row.showtime.format,
        movieTitle: row.showtime.movie_title,
        roomName: row.showtime.room_name,
      },
      seatsAmount: row.seats_amount,
      combosAmount: row.combos_amount,
      seats: row.seats.map(seat => ({
        rowLabel: seat.row_label,
        columnNumber: seat.column_number,
        span: seat.span,
        type: seat.seat_type,
        unitPrice: seat.unit_price,
      })),
      combos: row.combos.map(combo => ({
        name: combo.name,
        quantity: combo.quantity,
        unitPrice: combo.unit_price,
      })),
      confirmedAt: row.confirmed_at,
      cancelledAt: row.cancelled_at,
      refundAmount: row.refund_amount,
      refundPercent: row.refund_percent,
      refundedAt: row.refunded_at,
      manualRefundReference: row.manual_refund_reference,
      refundDemoEnabled: row.refund_demo_enabled,
      customerName: row.customer_name,
      customerEmail: row.customer_email,
      customerPhone: row.customer_phone,
    };
  },

  confirmManualRefund(id, reference) {
    return sessionRequest(`/admin/bookings/${id}/manual-refund`, { method: "POST", body: { reference } });
  },

  async cinemas({ signal }) {
    const cinemas = [];
    let page = 1;
    while (true) {
      const { data, pagination } = await api(`/cinemas?page=${page}&limit=100`, { signal });
      for (const { id, name } of data) cinemas.push({ id, name });
      if (page >= pagination.totalPages) return cinemas;
      page++;
    }
  },
};

function bookingScope(viewer) {
  return ["admin-bookings", viewer.id, viewer.role, viewer.cinema_id];
}

export function useBookings(source, viewer, query) {
  return useQuery({
    queryKey: [...bookingScope(viewer), "list", query],
    queryFn: ({ signal }) => source.list(query, { signal, role: viewer.role }),
    retry: false,
  });
}

export function useBookingDetail(source, viewer, id) {
  return useQuery({
    queryKey: [...bookingScope(viewer), "detail", id],
    queryFn: ({ signal }) => source.detail(id, { signal }),
    retry: false,
  });
}

export function useBookingCinemas(source, viewer) {
  return useQuery({
    queryKey: [...bookingScope(viewer), "cinemas"],
    queryFn: ({ signal }) => source.cinemas({ signal }),
    enabled: viewer.role === "admin",
    retry: false,
  });
}
