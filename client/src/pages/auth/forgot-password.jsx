import { useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { Link } from "react-router";
import { authErrorMessage } from "@/auth/auth-errors";
import { AuthPage, authLinkClass } from "@/auth/auth-page";
import { emailSchema } from "@/auth/schemas";
import { FormField } from "@/components/common/form-field";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api-client";

export function Component() {
  const [sentTo, setSentTo] = useState(null);
  const { register, handleSubmit, setError, formState: { errors, isSubmitting } } = useForm({
    resolver: zodResolver(emailSchema),
    defaultValues: { email: "" },
  });

  async function submit({ email }) {
    try {
      await api("/auth/forgot-password", { method: "POST", body: { email } });
      setSentTo(email);
    } catch (error) {
      setError("root", { message: authErrorMessage(error) });
    }
  }

  if (sentTo) {
    // The API answers the same for unknown emails, so the page does too.
    return (
      <AuthPage title="Kiểm tra email của bạn" className="max-w-[400px]">
        <p role="status" className="leading-7">
          Nếu <strong className="break-words">{sentTo}</strong> đã đăng ký tài khoản, bạn sẽ nhận được email có liên kết đặt lại mật khẩu.
          Liên kết dùng được một lần trong 30 phút.
        </p>
        <p className="text-sm text-muted-foreground">Không thấy email? Hãy xem thư mục Spam hoặc thử lại sau 1 phút.</p>
        <Button variant="outline" onClick={() => setSentTo(null)}>Gửi lại</Button>
        <p className="text-sm"><Link to="/login" className={authLinkClass}>Quay lại đăng nhập</Link></p>
      </AuthPage>
    );
  }

  return (
    <AuthPage title="Quên mật khẩu" description="Nhập email đã đăng ký, chúng tôi sẽ gửi liên kết để bạn đặt mật khẩu mới." className="max-w-[400px]">
      <form noValidate onSubmit={handleSubmit(submit)} className="flex flex-col gap-4">
        <FormField label="Email" type="email" autoComplete="email" error={errors.email?.message} {...register("email")} />
        {errors.root && <p role="alert" className="text-sm text-destructive">{errors.root.message}</p>}
        <Button disabled={isSubmitting}>{isSubmitting ? "Đang gửi…" : "Gửi liên kết đặt lại"}</Button>
      </form>
      <p className="text-sm">Nhớ mật khẩu rồi? <Link to="/login" className={authLinkClass}>Đăng nhập</Link></p>
    </AuthPage>
  );
}
