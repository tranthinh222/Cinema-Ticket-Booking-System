import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useBlocker, useLocation, useNavigate, useParams } from "react-router";
import { api } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { MovieEditor } from "./movie-editor";
import { adminToast } from "@/components/ui/admin-toast";

export function Component() {
  const { slug } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const [dirty, setDirty] = useState(false);
  const allowLeave = useRef(false);
  const backPath = `/admin/movies${location.search}`;
  const genres = useQuery({ queryKey: ["genres", "movie-editor"], queryFn: ({ signal }) => api("/genres?limit=100", { signal }) });
  const movie = useQuery({ queryKey: ["movie", slug], queryFn: ({ signal }) => api(`/movies/${slug}`, { signal }), enabled: Boolean(slug) });
  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty && !allowLeave.current && currentLocation.pathname !== nextLocation.pathname);

  useEffect(() => {
    if (blocker.state !== "blocked") return;
    if (window.confirm("Bạn có thay đổi chưa lưu. Rời trang và bỏ các thay đổi?")) blocker.proceed();
    else blocker.reset();
  }, [blocker]);
  useEffect(() => {
    function beforeUnload(event) {
      if (!dirty || allowLeave.current) return;
      event.preventDefault();
      event.returnValue = "";
    }
    window.addEventListener("beforeunload", beforeUnload);
    return () => window.removeEventListener("beforeunload", beforeUnload);
  }, [dirty]);

  function leave(message) {
    if (!message && dirty && !window.confirm("Bạn có thay đổi chưa lưu. Rời trang và bỏ các thay đổi?")) return;
    allowLeave.current = true;
    if (message) adminToast.success(message);
    navigate(backPath);
  }

  return <section>
    <title>{`${slug ? "Sửa phim" : "Thêm phim"} | StarReel Quản trị`}</title>
    {genres.isPending || (slug && movie.isPending) ? <div role="status" aria-label="Đang tải biểu mẫu phim" className="mt-5 space-y-4"><Skeleton className="h-20" /><Skeleton className="h-80" /></div>
      : genres.isError || (slug && movie.isError) ? <div role="alert" className="mt-5 rounded-xl border bg-card p-5">Không tải được dữ liệu phim. <Button variant="link" onClick={() => { genres.refetch(); if (slug) movie.refetch(); }}>Thử lại</Button> <Link to={backPath} className="underline">Về danh sách</Link></div>
        : <MovieEditor movie={slug ? movie.data : null} genres={genres.data.data} onClose={() => leave()} onSaved={leave} onDirtyChange={setDirty} />}
  </section>;
}
