import { useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { Link, Navigate, useLocation } from "react-router";
import { authErrorMessage } from "@/auth/auth-errors";
import { AuthPage, authLinkClass } from "@/auth/auth-page";
import { landingPath } from "@/auth/landing-path";
import { ResendVerification } from "@/auth/resend-verification";
import { GoogleSignIn } from "@/auth/google-sign-in";
import { loginSchema } from "@/auth/schemas";
import { FormField } from "@/components/common/form-field";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/session";

export function Component() {
  const { session, expired, notice, signIn, signInWithGoogle } = useAuth();
  const from = useLocation().state?.from;
  const [unverifiedEmail, setUnverifiedEmail] = useState(null);
  const [googleError, setGoogleError] = useState("");
  const [googleBusy, setGoogleBusy] = useState(false);
  const { register, handleSubmit, setError, formState: { errors, isSubmitting } } = useForm({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: "", password: "" },
  });

  // Also runs right after a successful sign-in.
  if (session) return <Navigate to={landingPath(session.user, from)} replace />;

  async function submit({ email, password }) {
    setUnverifiedEmail(null);
    try {
      await signIn(email, password);
    } catch (error) {
      if (error?.data?.code === "EMAIL_NOT_VERIFIED") setUnverifiedEmail(email);
      setError("root", { message: authErrorMessage(error) });
    }
  }

  async function googleSignIn(credential) {
    if (googleBusy) return;
    setGoogleBusy(true);
    setGoogleError("");
    try {
      await signInWithGoogle(credential);
    } catch (error) {
      setGoogleError(authErrorMessage(error));
    } finally {
      setGoogleBusy(false);
    }
  }

  return (
    <AuthPage title="Đăng nhập" className="max-w-[400px]">
      {notice && <p role="status" className="rounded-lg bg-secondary p-3 text-sm text-secondary-foreground">{notice}</p>}
      {expired && <p role="status" className="rounded-lg bg-secondary p-3 text-sm text-secondary-foreground">Phiên đã hết hạn. Vui lòng đăng nhập lại.</p>}
      <form noValidate onSubmit={handleSubmit(submit)} className="flex flex-col gap-4">
        <FormField label="Email" type="email" autoComplete="username" error={errors.email?.message} {...register("email")} />
        <FormField label="Mật khẩu" type="password" autoComplete="current-password" error={errors.password?.message} {...register("password")} />
        <Link to="/forgot-password" className={`${authLinkClass} -mt-2 self-end text-sm`}>Quên mật khẩu?</Link>
        {errors.root && <p role="alert" className="text-sm text-destructive">{errors.root.message}</p>}
        <Button disabled={isSubmitting}>{isSubmitting ? "Đang đăng nhập…" : "Đăng nhập"}</Button>
      </form>
      <GoogleSignIn clientId={import.meta.env.VITE_GOOGLE_CLIENT_ID?.trim()} onCredential={googleSignIn} />
      {googleBusy && <p role="status" className="text-sm text-muted-foreground">Đang đăng nhập bằng Google…</p>}
      {googleError && <p role="alert" className="text-sm text-destructive">{googleError}</p>}
      {unverifiedEmail && <ResendVerification key={unverifiedEmail} email={unverifiedEmail} />}
      <p className="text-sm">Chưa có tài khoản? <Link to="/register" state={{ from }} className={authLinkClass}>Đăng ký tài khoản</Link></p>
    </AuthPage>
  );
}
