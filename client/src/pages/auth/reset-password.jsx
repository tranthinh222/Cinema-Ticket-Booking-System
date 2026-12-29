import { useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { Link, useSearchParams } from "react-router";
import { authErrorMessage } from "@/auth/auth-errors";
import { AuthPage, authLinkClass } from "@/auth/auth-page";
import { resetPasswordSchema } from "@/auth/schemas";
import { FormField } from "@/components/common/form-field";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api-client";

const TOKEN = /^[A-Za-z0-9_-]{43}$/;

function InvalidLink() {
  return (
    <AuthPage title="Liên kết không còn hiệu lực" description="Liên kết đặt lại mật khẩu sai, đã được dùng hoặc đã quá 30 phút." className="max-w-[400px]">
      <Button asChild><Link to="/forgot-password">Nhận liên kết mới</Link></Button>
    </AuthPage>
  );
}

export function Component() {
  const token = useSearchParams()[0].get("token");
  const [status, setStatus] = useState("form");
  const { register, handleSubmit, setError, formState: { errors, isSubmitting } } = useForm({
    resolver: zodResolver(resetPasswordSchema),
    defaultValues: { password: "", confirm_password: "" },
  });

  async function submit({ password }) {
    try {
      await api("/auth/reset-password", { method: "POST", body: { token, password } });
      setStatus("done");
    } catch (error) {
      if (error?.data?.code === "INVALID_RESET_TOKEN") setStatus("invalid");
      else setError("root", { message: authErrorMessage(error) });
    }
  }

  if (!token || !TOKEN.test(token) || status === "invalid") return <InvalidLink />;
  if (status === "done") {
    return (
      <AuthPage title="Đã đặt lại mật khẩu" description="Mật khẩu mới đã được lưu và bạn đã được đăng xuất khỏi mọi thiết bị. Hãy đăng nhập lại." className="max-w-[400px]">
        <Button asChild><Link to="/login">Đăng nhập</Link></Button>
      </AuthPage>
    );
  }
  return (
    <AuthPage title="Đặt mật khẩu mới" className="max-w-[400px]">
      <form noValidate onSubmit={handleSubmit(submit)} className="flex flex-col gap-4">
        <FormField label="Mật khẩu mới" type="password" autoComplete="new-password" error={errors.password?.message} {...register("password")} />
        <FormField label="Nhập lại mật khẩu mới" type="password" autoComplete="new-password" error={errors.confirm_password?.message} {...register("confirm_password")} />
        <p className="text-sm text-muted-foreground">Ít nhất 8 ký tự, không dùng dấu tiếng Việt.</p>
        {errors.root && <p role="alert" className="text-sm text-destructive">{errors.root.message}</p>}
        <Button disabled={isSubmitting}>{isSubmitting ? "Đang lưu…" : "Lưu mật khẩu mới"}</Button>
      </form>
      <p className="text-sm"><Link to="/login" className={authLinkClass}>Quay lại đăng nhập</Link></p>
    </AuthPage>
  );
}
