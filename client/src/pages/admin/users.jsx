import { Fragment, useId, useState } from "react";
import { CircleCheck, LockKeyhole, MailWarning, Pencil, ShieldAlert, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { Pager } from "@/components/ui/pager";
import { formatVietnamDateTime } from "@/lib/formatters";
import { useSession } from "@/lib/session";
import { UserAccessForm } from "./user-access-form";
import { roleLabels, userErrorMessage, userSource, useUserCinemas, useUsers } from "./users-data";
import { SelectField } from "@/components/ui/select-field";

const statusLabels = { active: "Đang hoạt động", disabled: "Đã khóa" };
const statusBadges = {
  disabled: { label: "Đã khóa", Icon: LockKeyhole, tone: "border-rose-500/35 bg-rose-500/15 text-rose-800" },
  locked: { label: "Tạm khóa đăng nhập", Icon: ShieldAlert, tone: "border-amber-500/35 bg-amber-500/15 text-amber-900" },
  unverified: { label: "Chưa xác thực email", Icon: MailWarning, tone: "border-violet-500/35 bg-violet-500/15 text-violet-900" },
  active: { label: "Đang hoạt động", Icon: CircleCheck, tone: "border-emerald-500/35 bg-emerald-500/15 text-emerald-800" },
};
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
          <input name="q" type="search" maxLength={100} placeholder="Nhập tên hoặc email" className={field} />
        </label>
        <div className="grid min-w-36 flex-1 gap-1 text-sm font-medium">
          <label htmlFor={roleId}>Vai trò</label>
          <SelectField id={roleId} name="role" className={field}>
            <option value="">Tất cả</option>
            {Object.entries(roleLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </SelectField>
        </div>
        <div className="grid min-w-36 flex-1 gap-1 text-sm font-medium">
          <label htmlFor={statusId}>Trạng thái</label>
          <SelectField id={statusId} name="status" className={field}>
            <option value="">Tất cả</option>
            {Object.entries(statusLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </SelectField>
        </div>
        <div className="grid min-w-36 flex-1 gap-1 text-sm font-medium">
          <label htmlFor={cinemaId}>Cụm rạp</label>
          <SelectField id={cinemaId} name="cinema" className={field} disabled={!cinemas.data}>
            <option value="">Tất cả</option>
            {cinemas.data?.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
          </SelectField>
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
  const status = user.disabled ? "disabled" : user.locked ? "locked" : !user.email_verified ? "unverified" : "active";
  const { label, Icon, tone } = statusBadges[status];
  return <span className={`inline-flex min-h-8 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 py-1 text-xs font-semibold ${tone}`}>
    <Icon aria-hidden="true" className="size-4" />{label}
  </span>;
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
                  <Button type="button" variant="ghost" aria-expanded={editing === user.id}
                    aria-label={`Phân quyền cho ${user.full_name}`}
                    onClick={() => setEditing(current => (current === user.id ? null : user.id))}>
                    {editing === user.id ? <X aria-hidden="true" /> : <Pencil aria-hidden="true" />}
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
      <Pager label="Phân trang người dùng" page={query.page} totalPages={totalPages} total={users.data?.pagination.total}
        pending={users.isFetching} error={users.isError} onChange={(next) => setQuery(current => ({ ...current, page: next }))} />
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
    </section>
  );
}

export function Component() {
  const { user } = useSession();
  return <UserWorkspace viewer={user} />;
}
