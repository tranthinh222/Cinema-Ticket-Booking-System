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
      <title>Thông tin phim | Cinema</title>
      <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">
        Thông tin phim
      </h1>
      <Empty className="min-h-80 border bg-card">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <Film aria-hidden="true" />
          </EmptyMedia>
          <EmptyTitle>Thông tin phim chưa sẵn sàng</EmptyTitle>
          <EmptyDescription>
            Chi tiết phim và lịch chiếu sẽ sớm được cập nhật. Bạn có
            thể trở lại danh sách phim.
          </EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button asChild variant="outline">
            <Link to="/movies">Danh sách phim</Link>
          </Button>
        </EmptyContent>
      </Empty>
    </section>
  );
}
