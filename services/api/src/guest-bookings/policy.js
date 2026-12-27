export function cancellationEligibility(booking, now = new Date()) {
  const remaining = new Date(booking.starts_at).getTime() - new Date(now).getTime();
  const eligible = ['pending', 'confirmed'].includes(booking.status) && !booking.checked_in && remaining >= 3 * 3_600_000;
  const refundPercent = eligible && booking.status === 'confirmed' ? (remaining >= 24 * 3_600_000 ? 100 : 70) : 0;
  return { eligible, refundPercent, refundAmount: Math.floor(Number(booking.total_amount ?? 0) * refundPercent / 100) };
}
