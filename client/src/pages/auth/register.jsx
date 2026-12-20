import { useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { Link, Navigate, useLocation } from "react-router";
import { authErrorMessage } from "@/auth/auth-errors";
import { AuthPage, authLinkClass } from "@/auth/auth-page";
import { landingPath } from "@/auth/landing-path";
import { ResendVerification } from "@/auth/resend-verification";
import { registerSchema, toRegisterBody } from "@/auth/schemas";
import { FormField } from "@/components/common/form-field";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api-client";
import { useAuth } from "@/lib/session";

function CheckEmail({ email, sent }) {
  return (
    <AuthPage title="Kiểm tra email của bạn">
      <p role="status" className="leading-7">
        {sent ? (
          <>Chúng tôi đã gửi liên kết xác thực đến <strong className="break-words">{email}</strong>. Liên kết có hiệu lực trong 24 giờ.</>
        ) : (
          <>Tài khoản <strong className="break-words">{email}</strong> đã được tạo nhưng chưa gửi được email xác thực. Vui lòng gửi lại sau một phút.</>
        )}
      </p>
      <ResendVerification email={email} />
      <Link to="/login" className={authLinkClass}>Đến trang đăng nhập</Link>
    </AuthPage>
  );
}

export function Component() {
  const { session } = useAuth();
  const from = useLocation().state?.from;
  const [created, setCreated] = useState(null);
  const { register, handleSubmit, setError, formState: { errors, isSubmitting } } = useForm({
    resolver: zodResolver(registerSchema),
    defaultValues: { full_name: "", email: "", phone: "", password: "", confirm_password: "" },
  });

  if (session) return <Navigate to={landingPath(session.user, from)} replace />;
  if (created) return <CheckEmail {...created} />;

  async function submit(values) {
    try {
      const result = await api("/auth/register", { method: "POST", body: toRegisterBody(values) });
      setCreated({ email: result.user.email, sent: result.verification_email_sent });
    } catch (error) {
      const field = error?.data?.code === "EMAIL_TAKEN" ? "email" : "root";
      setError(field, { message: authErrorMessage(error) }, { shouldFocus: field === "email" });
    }
  }

  const field = (name) => ({ error: errors[name]?.message, ...register(name) });
  return (
    <AuthPage title="Đăng ký tài khoản" description="Tạo tài khoản để lưu thông tin và xem lại vé đã đặt.">
      <form noValidate onSubmit={handleSubmit(submit)} className="flex flex-col gap-4">
        <FormField label="Họ tên" autoComplete="name" {...field("full_name")} />
        <FormField label="Email" type="email" autoComplete="email" {...field("email")} />
        <FormField label="Số điện thoại (không bắt buộc)" type="tel" autoComplete="tel" {...field("phone")} />
        <FormField label="Mật khẩu" type="password" autoComplete="new-password" hint="Ít nhất 8 ký tự." {...field("password")} />
        <FormField label="Nhập lại mật khẩu" type="password" autoComplete="new-password" {...field("confirm_password")} />
        {errors.root && <p role="alert" className="text-sm text-destructive">{errors.root.message}</p>}
        <Button disabled={isSubmitting}>{isSubmitting ? "Đang tạo tài khoản…" : "Đăng ký"}</Button>
      </form>
      <p className="text-sm">Đã có tài khoản? <Link to="/login" state={{ from }} className={authLinkClass}>Đăng nhập ngay</Link></p>
    </AuthPage>
  );
}
