import { Fragment, useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { formatVietnamDateTime } from "@/lib/formatters";
import { useSession } from "@/lib/session";
import { UserAccessForm } from "./user-access-form";
import { roleLabels, userErrorMessage, userSource, useUserCinemas, useUsers } from "./users-data";

const statusLabels = { active: "Đang hoạt động", disabled: "Đã khóa" };
const initialQuery = { q: "", role: "", status: "", cinema: "", page: 1, pageSize: 20 };
const field = "h-11 w-full rounded-lg border border-input bg-background px-3";

function UserFilters({ cinemas, onSubmit }) {
  const roleId = useId();
  const statusId = useId();
  const cinemaId = useId();
  return (
    <form onSubmit={(event) => {
      event.preventDefault();
      const data = new FormData(event.currentTarget);
      onSubmit({
        q: String(data.get("q")).trim(),
        role: data.get("role"),
        status: data.get("status"),
        cinema: data.get("cinema") ?? "",
      });
    }}>
      <fieldset className="flex min-w-0 flex-wrap items-end gap-3 rounded-xl border bg-card p-4">
        <label className="grid min-w-48 flex-[2] gap-1 text-sm font-medium">
          Tìm theo tên hoặc email
          <input name="q" type="search" maxLength={100} className={field} />
        </label>
        <div className="grid min-w-36 flex-1 gap-1 text-sm font-medium">
          <label htmlFor={roleId}>Vai trò</label>
          <select id={roleId} name="role" className={field}>
            <option value="">Tất cả</option>
            {Object.entries(roleLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </div>
        <div className="grid min-w-36 flex-1 gap-1 text-sm font-medium">
          <label htmlFor={statusId}>Trạng thái</label>
          <select id={statusId} name="status" className={field}>
            <option value="">Tất cả</option>
            {Object.entries(statusLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </div>
        <div className="grid min-w-36 flex-1 gap-1 text-sm font-medium">
          <label htmlFor={cinemaId}>Cụm rạp</label>
          <select id={cinemaId} name="cinema" className={field} disabled={!cinemas.data}>
            <option value="">Tất cả</option>
            {cinemas.data?.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
          </select>
        </div>
        <Button type="submit" className="w-full sm:w-auto">Áp dụng bộ lọc</Button>
        <Button type="reset" variant="outline" className="w-full sm:w-auto" onClick={() => onSubmit({})}>Xóa bộ lọc</Button>
        {cinemas.isError && (
          <div className="flex basis-full flex-wrap items-center gap-2 text-sm">
            <p role="alert">Không thể tải danh mục rạp.</p>
            <Button type="button" variant="outline" onClick={() => cinemas.refetch()}>Tải lại danh mục rạp</Button>
          </div>
        )}
      </fieldset>
    </form>
  );
}

function StatusBadge({ user }) {
  if (user.disabled) return <span className="rounded-full bg-destructive/10 px-2.5 py-1 text-destructive">Đã khóa</span>;
  if (user.locked) return <span className="rounded-full bg-secondary px-2.5 py-1">Tạm khóa đăng nhập</span>;
  if (!user.email_verified) return <span className="rounded-full bg-secondary px-2.5 py-1">Chưa xác thực email</span>;
  return <span>Đang hoạt động</span>;
}

function UserTable({ rows, viewer, source, cinemas }) {
  const [editing, setEditing] = useState(null);
  return (
    <div role="region" aria-label="Bảng người dùng, có thể cuộn ngang" tabIndex={0}
      className="overflow-x-auto rounded-xl border bg-card focus-visible:outline-2 focus-visible:outline-ring">
      <table className="w-full min-w-[52rem] text-left text-sm">
        <caption className="sr-only">Danh sách người dùng</caption>
        <thead className="border-b bg-muted/50">
          <tr>{["Người dùng", "Vai trò", "Cụm rạp", "Trạng thái", "Ngày tạo", "Phân quyền"].map(label =>
            <th key={label} scope="col" className="px-4 py-3 font-semibold">{label}</th>,
          )}</tr>
        </thead>
        <tbody className="divide-y">
          {rows.map(user => (
            <Fragment key={user.id}>
              <tr>
                <th scope="row" className="px-4 py-3 font-normal">
                  <span className="block font-medium">{user.full_name}</span>
                  <span className="block text-muted-foreground wrap-anywhere">{user.email}</span>
                </th>
                <td className="px-4 py-3">{roleLabels[user.role] ?? user.role}</td>
                <td className="px-4 py-3">{user.cinema_name ?? "—"}</td>
                <td className="px-4 py-3"><StatusBadge user={user} /></td>
                <td className="whitespace-nowrap px-4 py-3">{formatVietnamDateTime(user.created_at)}</td>
                <td className="px-4 py-3">
                  <Button type="button" variant="outline" aria-expanded={editing === user.id}
                    aria-label={`Phân quyền cho ${user.full_name}`}
                    onClick={() => setEditing(current => (current === user.id ? null : user.id))}>
                    {editing === user.id ? "Đóng" : "Sửa"}
                  </Button>
                </td>
              </tr>
              {editing === user.id && (
                <tr>
                  <td colSpan={6} className="px-4 pb-4">
                    <UserAccessForm user={user} viewer={viewer} source={source} cinemas={cinemas} />
                  </td>
                </tr>
              )}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function UserWorkspace({ viewer, source = userSource }) {
  const [query, setQuery] = useState(initialQuery);
  const users = useUsers(source, viewer, query);
  const cinemas = useUserCinemas(source, viewer);
  const totalPages = Math.max(1, users.data?.pagination.totalPages ?? 1);
  const filtered = Boolean(query.q || query.role || query.status || query.cinema);
  const retry = users.isError && users.error.status !== 401 && users.error.status !== 403;

  return (
    <section className="mt-4 space-y-4">
      <title>Người dùng | StarReel Quản trị</title>
      <h1 className="text-3xl font-bold tracking-tight">Người dùng</h1>
      <p className="text-sm text-muted-foreground">Phân vai trò và gán nhân viên, quản lý rạp vào cụm rạp.</p>
      <UserFilters cinemas={cinemas} onSubmit={(filters) => setQuery({ ...initialQuery, ...filters })} />
      {users.isPending ? (
        <div role="status" className="space-y-3">
          <span>Đang tải danh sách người dùng…</span>
          <Skeleton aria-hidden="true" className="h-28" />
        </div>
      ) : users.isError ? (
        <div className="space-y-3 rounded-xl border bg-card p-4">
          <p role="alert">{userErrorMessage(users.error)}</p>
          {retry && <Button type="button" variant="outline" onClick={() => users.refetch()}>Thử lại</Button>}
        </div>
      ) : users.data.data.length ? (
        <UserTable rows={users.data.data} viewer={viewer} source={source} cinemas={cinemas} />
      ) : (
        <Empty className="border bg-card">
          <EmptyTitle role="status">{filtered ? "Không có người dùng phù hợp" : "Chưa có người dùng"}</EmptyTitle>
          {filtered && <EmptyDescription>Hãy thay đổi từ khóa hoặc bộ lọc.</EmptyDescription>}
        </Empty>
      )}
      {totalPages > 1 && (
        <nav aria-label="Phân trang người dùng" className="flex flex-wrap items-center justify-end gap-2">
          <Button variant="outline" disabled={users.isFetching || query.page === 1}
            onClick={() => setQuery(current => ({ ...current, page: current.page - 1 }))}>Trang trước</Button>
          <span role="status" className="text-sm">Trang {query.page} / {totalPages}</span>
          <Button variant="outline" disabled={users.isFetching || query.page >= totalPages}
            onClick={() => setQuery(current => ({ ...current, page: current.page + 1 }))}>Trang sau</Button>
        </nav>
      )}
    </section>
  );
}

export function Component() {
  const { user } = useSession();
  return <UserWorkspace viewer={user} />;
}
