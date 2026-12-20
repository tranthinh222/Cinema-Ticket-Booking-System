export function cancellationEligibility(booking, now = new Date()) {
  const hours = (new Date(booking.starts_at).getTime() - now.getTime()) / 3_600_000;
  return { eligible: ['pending', 'confirmed'].includes(booking.status) && !booking.checked_in && hours >= 3 };
}
