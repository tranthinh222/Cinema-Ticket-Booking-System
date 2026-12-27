export const movieStatuses = {
  now_showing: "Đang chiếu",
  coming_soon: "Sắp chiếu",
  ended: "Đã kết thúc",
};

export const movieStatusClasses = {
  now_showing: "bg-emerald-100 text-emerald-900 dark:bg-emerald-900/40 dark:text-emerald-100",
  coming_soon: "bg-sky-100 text-sky-900 dark:bg-sky-900/40 dark:text-sky-100",
  ended: "bg-muted text-foreground",
};

export const ageRatings = ["P", "K", "T13", "T16", "T18"];

export function movieSharePath(slug) {
  const base = (import.meta.env.VITE_API_BASE_URL || "/api").replace(/\/+$/, "");
  return `${base}/movies/${encodeURIComponent(slug)}/share`;
}

export function safeMovieImageUrl(value) {
  if (!value) return null;
  try {
    const url = new URL(value);
    return ["http:", "https:"].includes(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}

// Showtimes of one movie across every date, where the customer picks a screening to book.
export function movieBookingPath(movie) {
  return `/showtimes?movie_id=${movie.id}`;
}

// "119 phút · Hài · Tình cảm" for cards and the featured movie.
export function movieMeta(movie, genreLimit = 2) {
  const genres = (movie.genres ?? []).slice(0, genreLimit).map((genre) => genre.name);
  return [movie.duration_minutes && `${movie.duration_minutes} phút`, ...genres].filter(Boolean).join(" · ");
}

export function movieListPath(filters = {}) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value !== undefined && value !== null && value !== "") params.set(key, String(value));
  }
  return `/movies${params.size ? `?${params}` : ""}`;
}

export function movieErrorMessage(error) {
  if (error?.status === 401 || error?.status === 403) return "Bạn cần đăng nhập bằng tài khoản quản trị để lưu phim.";
  if (error?.status === 409) return "Tên hoặc mã phim đã tồn tại. Hãy kiểm tra lại.";
  if (error?.status === 400) return "Dữ liệu chưa hợp lệ. Hãy kiểm tra các trường trong biểu mẫu.";
  if (error?.status === 404) return "Phim không còn tồn tại. Hãy tải lại danh sách.";
  return "Chưa thể kết nối đến máy chủ. Vui lòng thử lại.";
}
