import { useQuery } from "@tanstack/react-query";

// The booking API and its authorization contract are pending. Enable the
// production source only after it maps the agreed API to the booking view.
export const bookingSource = null;

export function useBookings(source, viewer, query) {
  return useQuery({
    queryKey: ["admin-bookings", viewer.id, viewer.role, viewer.cinema_id, query],
    enabled: source !== null,
    queryFn: ({ signal }) => source.list(query, { signal }),
  });
}
