import { useMutation } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api-client";
import { authErrorMessage } from "./auth-errors";

export function ResendVerification({ email }) {
  const resend = useMutation({
    mutationFn: () => api("/auth/resend-verification", { method: "POST", body: { email } }),
  });
  return (
    <div className="flex flex-col items-start gap-2">
      <Button type="button" variant="outline" disabled={resend.isPending} onClick={() => resend.mutate()}>
        {resend.isPending ? "Đang gửi…" : "Gửi lại email xác thực"}
      </Button>
      {resend.isSuccess && (
        <p role="status" className="text-sm">
          Nếu tài khoản cần xác thực, email mới sẽ đến trong ít phút. Mỗi phút chỉ gửi được một email.
        </p>
      )}
      {resend.isError && <p role="alert" className="text-sm text-destructive">{authErrorMessage(resend.error)}</p>}
    </div>
  );
}
