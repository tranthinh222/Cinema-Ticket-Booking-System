import { Skeleton } from "@/components/ui/skeleton";

export function LoadingPage() {
  return (
    <main className="mx-auto flex min-h-svh max-w-6xl flex-col gap-8 px-5 py-12 sm:px-8">
      <h1 role="status" className="text-lg font-semibold">
        Đang tải trang…
      </h1>
      <div aria-hidden="true" className="flex flex-col gap-5">
        <Skeleton className="h-12 w-3/4 max-w-lg" />
        <Skeleton className="h-6 w-full max-w-md" />
        <Skeleton className="h-64 w-full rounded-2xl" />
      </div>
    </main>
  );
}
