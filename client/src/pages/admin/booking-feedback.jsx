import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

export function BookingLoading({ children }) {
  return (
    <div role="status" className="space-y-3">
      <span>{children}</span>
      <Skeleton className="h-28" aria-hidden="true" />
    </div>
  );
}

export function BookingError({ error, detail = false, onRetry }) {
  let message = detail ? "Không thể tải chi tiết đặt chỗ." : "Không thể tải danh sách đặt chỗ.";
  switch (error.status) {
    case 401: message = "Phiên đã hết hạn. Vui lòng đăng nhập lại."; break;
    case 403: message = "Bạn không có quyền xem đặt chỗ."; break;
    case 404:
      if (detail) message = "Đặt chỗ không tồn tại hoặc nằm ngoài phạm vi truy cập.";
      break;
  }

  const retry = error.status !== 401 && error.status !== 403 && !(detail && error.status === 404);
  return (
    <div className="space-y-3 rounded-xl border bg-card p-4">
      <p role="alert">{message}</p>
      {retry && <Button type="button" variant="outline" onClick={onRetry}>Thử lại</Button>}
    </div>
  );
}
