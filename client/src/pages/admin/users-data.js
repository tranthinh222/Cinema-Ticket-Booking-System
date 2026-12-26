import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api-client";
import { adminRequest } from "@/lib/session";

export const roleLabels = { customer: "Khách hàng", staff: "Nhân viên", manager: "Quản lý rạp", admin: "Quản trị viên" };
export const cinemaRoles = ["staff", "manager"];

export const userSource = {
  list({ q, role, status, cinema, page, pageSize }, { signal }) {
    const params = new URLSearchParams({ page: String(page), limit: String(pageSize) });
    if (q) params.set("q", q);
    if (role) params.set("role", role);
    if (status) params.set("status", status);
    if (cinema) params.set("cinema_id", cinema);
    return adminRequest(`/admin/users?${params}`, { signal });
  },
  update(id, changes) {
    return adminRequest(`/admin/users/${id}`, { method: "PATCH", body: changes });
  },
  async cinemas({ signal }) {
    const cinemas = [];
    for (let page = 1; ; page++) {
      const { data, pagination } = await api(`/cinemas?page=${page}&limit=100`, { signal });
      for (const { id, name } of data) cinemas.push({ id, name });
      if (page >= pagination.totalPages) return cinemas;
    }
  },
};

const usersKey = (viewer) => ["admin-users", viewer.id];

export function useUsers(source, viewer, query) {
  return useQuery({
    queryKey: [...usersKey(viewer), query],
    queryFn: ({ signal }) => source.list(query, { signal }),
    placeholderData: keepPreviousData,
    retry: false,
  });
}

export function useUserCinemas(source, viewer) {
  return useQuery({
    queryKey: [...usersKey(viewer), "cinemas"],
    queryFn: ({ signal }) => source.cinemas({ signal }),
    staleTime: 5 * 60 * 1000,
    retry: false,
  });
}

export function useUpdateUser(source, viewer) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, changes }) => source.update(id, changes),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: usersKey(viewer) }),
  });
}

const messages = {
  CINEMA_REQUIRED: "Nhân viên và quản lý rạp cần được gán một cụm rạp.",
  CINEMA_NOT_FOUND: "Cụm rạp đã chọn không còn tồn tại.",
  CINEMA_NOT_ALLOWED: "Chỉ nhân viên và quản lý rạp mới thuộc một cụm rạp.",
  CANNOT_CHANGE_OWN_ACCESS: "Bạn không thể tự hạ quyền hoặc khóa tài khoản của chính mình.",
  NOT_FOUND: "Không tìm thấy tài khoản này.",
  VALIDATION_ERROR: "Thông tin chưa hợp lệ. Vui lòng kiểm tra lại.",
};

export function userErrorMessage(error) {
  if (error?.status === 403) return "Chỉ quản trị viên mới được quản lý người dùng.";
  if (error?.status === 401) return "Phiên đã hết hạn. Vui lòng đăng nhập lại.";
  return messages[error?.data?.code] ?? "Không thể kết nối. Vui lòng thử lại.";
}
