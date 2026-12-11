export const movieStatuses = {
  now_showing: "Đang chiếu",
  coming_soon: "Sắp chiếu",
  ended: "Đã kết thúc",
};

export const ageRatings = ["P", "K", "T13", "T16", "T18"];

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
