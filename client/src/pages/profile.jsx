import { useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { authErrorMessage } from "@/auth/auth-errors";
import { RequireRole } from "@/auth/require-role";
import { passwordChangeSchema, profileSchema } from "@/auth/schemas";
import { FormField } from "@/components/common/form-field";
import { Button } from "@/components/ui/button";
import { sessionRequest, useAuth } from "@/lib/session";

const roleLabels = { customer: "Khách hàng", staff: "Nhân viên", manager: "Quản lý rạp", admin: "Quản trị viên" };
export const passwordChangedNotice = "Đã đổi mật khẩu. Vui lòng đăng nhập lại bằng mật khẩu mới.";

// The fields returned by the API that the session keeps for the signed-in user.
const toSessionUser = ({ id, email, full_name, phone, role, cinema_id, email_verified }) =>
  ({ id, email, full_name, phone, role, cinema_id, email_verified });

function ProfileForm({ user, onSaved }) {
  const [saved, setSaved] = useState(false);
  const { register, handleSubmit, setError, reset, formState: { errors, isSubmitting, isDirty } } = useForm({
    resolver: zodResolver(profileSchema),
    defaultValues: { full_name: user.full_name, phone: user.phone ?? "" },
  });

  async function submit(values) {
    setSaved(false);
    try {
      const updated = await sessionRequest("/users/me", { method: "PATCH", body: values });
      onSaved(toSessionUser(updated));
      reset({ full_name: updated.full_name, phone: updated.phone ?? "" });
      setSaved(true);
    } catch (error) {
      setError("root", { message: authErrorMessage(error) });
    }
  }

  return (
    <form noValidate onSubmit={handleSubmit(submit)} aria-labelledby="profile-heading"
      className="flex flex-col gap-4 rounded-xl border bg-card p-5">
      <h2 id="profile-heading" className="text-xl font-semibold">Thông tin cá nhân</h2>
      <FormField label="Email" value={user.email} readOnly disabled hint="Email dùng để đăng nhập, không thể thay đổi." />
      <FormField label="Họ tên" autoComplete="name" error={errors.full_name?.message} {...register("full_name")} />
      <FormField label="Số điện thoại" type="tel" inputMode="numeric" autoComplete="tel"
        hint="Để trống nếu không muốn lưu số điện thoại." error={errors.phone?.message} {...register("phone")} />
      {errors.root && <p role="alert" className="text-sm text-destructive">{errors.root.message}</p>}
      {saved && !isDirty && <p role="status" className="text-sm text-green-800 dark:text-green-200">Đã lưu thông tin.</p>}
      <Button disabled={isSubmitting || !isDirty} className="self-start">{isSubmitting ? "Đang lưu…" : "Lưu thay đổi"}</Button>
    </form>
  );
}

function PasswordForm({ onChanged }) {
  const { register, handleSubmit, setError, formState: { errors, isSubmitting } } = useForm({
    resolver: zodResolver(passwordChangeSchema),
    defaultValues: { current_password: "", new_password: "", confirm_password: "" },
  });

  async function submit({ current_password, new_password }) {
    try {
      await sessionRequest("/users/me/password", { method: "PUT", body: { current_password, new_password } });
      // The API has signed out every session, this one included.
      onChanged();
    } catch (error) {
      if (error?.data?.code === "INVALID_CURRENT_PASSWORD") {
        setError("current_password", { message: authErrorMessage(error) });
      } else {
        setError("root", { message: authErrorMessage(error) });
      }
    }
  }

  return (
    <form noValidate onSubmit={handleSubmit(submit)} aria-labelledby="password-heading"
      className="flex flex-col gap-4 rounded-xl border bg-card p-5">
      <h2 id="password-heading" className="text-xl font-semibold">Đổi mật khẩu</h2>
      <p className="text-sm text-muted-foreground">Sau khi đổi, mọi thiết bị đang đăng nhập sẽ bị đăng xuất.</p>
      <FormField label="Mật khẩu hiện tại" type="password" autoComplete="current-password"
        error={errors.current_password?.message} {...register("current_password")} />
      <FormField label="Mật khẩu mới" type="password" autoComplete="new-password" hint="Ít nhất 8 ký tự."
        error={errors.new_password?.message} {...register("new_password")} />
      <FormField label="Nhập lại mật khẩu mới" type="password" autoComplete="new-password"
        error={errors.confirm_password?.message} {...register("confirm_password")} />
      {errors.root && <p role="alert" className="text-sm text-destructive">{errors.root.message}</p>}
      <Button disabled={isSubmitting} className="self-start">{isSubmitting ? "Đang đổi…" : "Đổi mật khẩu"}</Button>
    </form>
  );
}

function Profile() {
  const { session, updateUser, signOut } = useAuth();
  const { user } = session;
  return (
    <section className="mx-auto max-w-2xl space-y-6">
      <title>Hồ sơ cá nhân | StarReel</title>
      <div className="space-y-1">
        <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">Hồ sơ cá nhân</h1>
        <p className="text-muted-foreground">Vai trò: {roleLabels[user.role] ?? user.role}</p>
      </div>
      <ProfileForm user={user} onSaved={updateUser} />
      <PasswordForm onChanged={() => signOut({ notice: passwordChangedNotice })} />
    </section>
  );
}

export function Component() {
  const { session } = useAuth();
  return (
    <RequireRole deniedElement="section">
      {session && <Profile key={session.user.id} />}
    </RequireRole>
  );
}
