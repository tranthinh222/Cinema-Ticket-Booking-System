import { Button } from "@/components/ui/button";
import { isRouteErrorResponse, useRouteError } from "react-router";

export function RouteError() {
  const error = useRouteError();
  const notFound = isRouteErrorResponse(error) && error.status === 404;

  return (
    <main className="mx-auto flex min-h-svh max-w-2xl flex-col justify-center gap-5 px-6 py-20">
      <title>
        {notFound
          ? "Không tìm thấy trang | StarReel"
          : "Không thể tải trang | StarReel"}
      </title>
      <h1 className="text-3xl font-bold tracking-tight">
        {notFound ? "Không tìm thấy trang" : "Không thể tải trang"}
      </h1>
      <p className="leading-7 text-muted-foreground">
        {notFound
          ? "Trang bạn tìm kiếm không tồn tại."
          : "Vui lòng tải lại trang. Nếu vẫn không truy cập được, bạn có thể quay về trang chủ."}
      </p>
      <div className="flex flex-wrap gap-3">
        <Button onClick={() => window.location.reload()}>
          Tải lại trang
        </Button>
        <Button asChild variant="outline">
          <a href="/">Về trang chủ</a>
        </Button>
      </div>
    </main>
  );
}
