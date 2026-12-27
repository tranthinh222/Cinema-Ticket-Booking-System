import { useEffect, useState } from "react";

// The API keeps held seats for 10 minutes; warn the customer for the last two.
export const HOLD_WARNING_MS = 2 * 60_000;

// Seconds the expired notice stays up before the customer is sent back to the seat map.
export const HOLD_EXPIRED_RETURN_SECONDS = 5;

// Milliseconds left on a hold, never negative; null when there is no usable expiry time.
export function holdRemainingMs(expiresAt, now = Date.now()) {
  if (!expiresAt) return null;
  const end = new Date(expiresAt).getTime();
  if (!Number.isFinite(end)) return null;
  return Math.max(0, end - now);
}

// 9:05 left -> "09:05". Rounds up so the clock never shows 00:00 before the hold ends.
export function formatCountdown(ms) {
  const totalSeconds = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

export function holdPhase(ms) {
  if (ms === null) return "none";
  if (ms <= 0) return "expired";
  return ms <= HOLD_WARNING_MS ? "warning" : "active";
}

// Ticks once a second while the hold is running and stops once it has expired.
export function useHoldCountdown(expiresAt) {
  const [now, setNow] = useState(() => Date.now());
  const remaining = holdRemainingMs(expiresAt, now);
  const running = remaining !== null && remaining > 0;
  useEffect(() => {
    if (!running) return undefined;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [running]);
  return { remaining, phase: holdPhase(remaining) };
}
