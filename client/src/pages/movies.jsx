import { Film } from "lucide-react";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  EmptyDescription,
  EmptyContent,
} from "@/components/ui/empty";

export function Component() {
  return (
    <section className="flex flex-col gap-8">
      <title>Phim | Cinema</title>
      <div className="flex flex-col gap-3">
        <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">
          Khám phá phim
        </h1>
        <p className="text-muted-foreground">
          Tìm bộ phim cho buổi hẹn điện ảnh tiếp theo.
        </p>
      </div>
      <Empty className="min-h-80 border bg-card">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <Film aria-hidden="true" />
          </EmptyMedia>
          <EmptyTitle>Phim sẽ sớm được cập nhật</EmptyTitle>
          <EmptyDescription>
            Chưa có danh sách phim để bạn lựa chọn. Hãy quay lại sau
            để xem phim và lịch chiếu mới.
          </EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button asChild variant="outline">
            <Link to="/">Về trang chủ</Link>
          </Button>
        </EmptyContent>
      </Empty>
    </section>
  );
}
