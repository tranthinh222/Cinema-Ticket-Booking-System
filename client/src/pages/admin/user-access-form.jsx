import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { cinemaRoles, roleLabels, useUpdateUser, userErrorMessage } from "./users-data";

const field = "h-11 w-full rounded-lg border border-input bg-background px-3";

/** Role, cinema and status of one account. The API applies the same rules and signs the user out. */
export function UserAccessForm({ user, viewer, source, cinemas, onDone }) {
  const roleId = useId();
  const cinemaId = useId();
  const [role, setRole] = useState(user.role);
  const [cinema, setCinema] = useState(user.cinema_id ? String(user.cinema_id) : "");
  const [notice, setNotice] = useState("");
  const update = useUpdateUser(source, viewer);
  const self = user.id === viewer.id;
  const needsCinema = cinemaRoles.includes(role);

  function save(changes, message) {
    setNotice("");
    update.mutate({ id: user.id, changes }, {
      onSuccess: () => { setNotice(message); onDone?.(); },
    });
  }

  return (
    <div className="grid gap-3 rounded-lg border bg-background p-4 text-sm">
      <form className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end" onSubmit={(event) => {
        event.preventDefault();
        save({ role, cinema_id: needsCinema ? Number(cinema) : null }, "Đã cập nhật phân quyền.");
      }}>
        <div className="grid gap-1 font-medium">
          <label htmlFor={roleId}>Vai trò</label>
          <select id={roleId} className={field} value={role} disabled={self} onChange={(event) => setRole(event.target.value)}>
            {Object.entries(roleLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </div>
        {needsCinema && (
          <div className="grid gap-1 font-medium">
            <label htmlFor={cinemaId}>Cụm rạp</label>
            <select id={cinemaId} className={field} value={cinema} required disabled={!cinemas.data}
              onChange={(event) => setCinema(event.target.value)}>
              <option value="">Chọn cụm rạp</option>
              {cinemas.data?.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
            </select>
          </div>
        )}
        <Button type="submit" disabled={self || update.isPending || (needsCinema && !cinema)}>Lưu phân quyền</Button>
      </form>
      {self && <p className="text-muted-foreground">Bạn không thể tự đổi vai trò hoặc khóa tài khoản của chính mình.</p>}
      {!self && (
        <div className="flex flex-wrap items-center gap-3">
          {user.disabled ? (
            <Button type="button" variant="outline" disabled={update.isPending}
              onClick={() => save({ disabled: false }, "Đã mở khóa tài khoản.")}>Mở khóa tài khoản</Button>
          ) : (
            <Button type="button" variant="destructive" disabled={update.isPending}
              onClick={() => save({ disabled: true }, "Đã khóa tài khoản và đăng xuất mọi phiên.")}>Khóa tài khoản</Button>
          )}
          <p className="text-muted-foreground">Đổi vai trò, cụm rạp hoặc khóa tài khoản sẽ đăng xuất người dùng khỏi mọi thiết bị.</p>
        </div>
      )}
      {update.isError && <p role="alert" className="text-destructive">{userErrorMessage(update.error)}</p>}
      {notice && <p role="status" className="text-green-800 dark:text-green-200">{notice}</p>}
    </div>
  );
}
