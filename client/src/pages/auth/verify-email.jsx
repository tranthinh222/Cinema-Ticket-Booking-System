import { useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQuery } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { Link, useSearchParams } from "react-router";
import { authErrorMessage } from "@/auth/auth-errors";
import { AuthPage } from "@/auth/auth-page";
import { ResendVerification } from "@/auth/resend-verification";
import { emailSchema } from "@/auth/schemas";
import { FormField } from "@/components/common/form-field";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api-client";

function RequestNewLink() {
  const [email, setEmail] = useState(null);
  const { register, handleSubmit, formState: { errors } } = useForm({
    resolver: zodResolver(emailSchema),
    defaultValues: { email: "" },
  });
  if (email) return <><p>Gửi liên kết mới đến <strong className="break-words">{email}</strong>?</p><ResendVerification email={email} /></>;
  return (
    <form noValidate onSubmit={handleSubmit((values) => setEmail(values.email))} className="flex flex-col gap-4">
      <FormField label="Email đã đăng ký" type="email" autoComplete="email" error={errors.email?.message} {...register("email")} />
      <Button>Nhận liên kết mới</Button>
    </form>
  );
}

export function Component() {
  const token = useSearchParams()[0].get("token");
  // Verifying is idempotent, and Query sends it once even under StrictMode.
  const verification = useQuery({
    queryKey: ["auth", "verify-email", token],
    queryFn: () => api("/auth/verify-email", { method: "POST", body: { token } }),
    enabled: Boolean(token),
    staleTime: Infinity,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });

  if (verification.isSuccess) {
    return (
      <AuthPage title="Email đã được xác thực" description="Bạn có thể đăng nhập bằng tài khoản vừa tạo.">
        <Button asChild><Link to="/login">Đăng nhập</Link></Button>
      </AuthPage>
    );
  }
  if (!token || verification.error?.status === 400) {
    return (
      <AuthPage title="Liên kết không còn hiệu lực" description="Liên kết xác thực sai, đã được thay thế hoặc đã quá 24 giờ. Nhập email để nhận liên kết mới.">
        <RequestNewLink />
      </AuthPage>
    );
  }
  return (
    <AuthPage title="Xác thực email">
      {verification.isFetching
        ? <p role="status">Đang xác thực…</p>
        : <><p role="alert" className="text-destructive">{authErrorMessage(verification.error)}</p><Button onClick={() => verification.refetch()}>Thử lại</Button></>}
    </AuthPage>
  );
}
