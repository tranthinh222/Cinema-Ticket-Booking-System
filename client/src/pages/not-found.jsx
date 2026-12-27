import { Link } from "react-router";
import { Button } from "@/components/ui/button";

export function Component() {
  return (
    <section className="mx-auto flex max-w-xl flex-col items-start gap-5 py-8 sm:py-16">
      <title>Không tìm thấy trang | StarReel</title>
      <p
        className="text-6xl font-bold tracking-tight text-primary"
        aria-hidden="true"
      >
        404
      </p>
      <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">
        Không tìm thấy trang
      </h1>
      <p className="max-w-md leading-7 text-muted-foreground">
        Đường dẫn không tồn tại hoặc trang đã được chuyển đi. Bạn có thể
        về trang chủ hoặc khám phá danh sách phim.
      </p>
      <div className="flex flex-wrap gap-3">
        <Button asChild>
          <Link to="/">Về trang chủ</Link>
        </Button>
        <Button asChild variant="outline">
          <Link to="/movies">Khám phá phim</Link>
        </Button>
      </div>
    </section>
  );
}
