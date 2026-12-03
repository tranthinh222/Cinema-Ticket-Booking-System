import { Link } from "react-router";
import { Button } from "@/components/ui/button";

export function Component() {
  return (
    <section className="grid grid-cols-1 items-center gap-10 py-4 md:grid-cols-[1.2fr_1fr] md:gap-16 md:py-12">
      <title>Cinema — Trang chủ</title>
      <div className="flex flex-col items-start gap-6">
        <h1 className="max-w-xl text-4xl leading-tight font-bold tracking-tight sm:text-5xl lg:text-6xl">
          Hẹn bạn tại rạp chiếu phim.
        </h1>
        <p className="max-w-lg text-lg leading-8 text-muted-foreground">
          Một bộ phim hay, một chỗ ngồi yêu thích. Bắt đầu buổi hẹn
          điện ảnh của bạn tại Cinema.
        </p>
        <Button asChild size="lg">
          <Link to="/movies">Khám phá phim</Link>
        </Button>
        <p className="max-w-sm text-sm leading-6 text-muted-foreground">
          Danh sách phim và lịch chiếu sẽ sớm được cập nhật.
        </p>
      </div>
      <div className="flex justify-center" aria-hidden="true">
        <div className="cinema-stage">
          <div className="cinema-screen" />
          {[0, 1, 2, 3].map((row) => (
            <div key={row} className="cinema-seat-row">
              {[0, 1, 2, 3, 4, 5].map((seat) => (
                <span key={seat} className="cinema-seat" />
              ))}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
