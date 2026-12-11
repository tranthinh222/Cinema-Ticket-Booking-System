import { useState } from "react";
import { useMatches, Link } from "react-router";
import { Button } from "@/components/ui/button";
import { signIn, signOut, sessionExpired, useSession } from "@/lib/session";

function Login() {
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");
	async function submit(event) {
		event.preventDefault();
		const fields = new FormData(event.currentTarget);
		setBusy(true);
		setError("");
		try { await signIn(fields.get("email"), fields.get("password")); }
		catch (cause) {
			setError(({401:"Email hoặc mật khẩu chưa đúng.",403:"Tài khoản chưa được phép đăng nhập.",423:"Tài khoản tạm khóa. Vui lòng thử lại sau."})[cause.status] ?? "Không thể kết nối. Vui lòng thử lại.");
		} finally { setBusy(false); }
	}
	return <main className="mx-auto max-w-md space-y-4 px-5 py-16">
		<h1 className="text-2xl font-bold">Đăng nhập quản trị</h1>
		{sessionExpired() && <p role="status">Phiên đã hết hạn. Vui lòng đăng nhập lại.</p>}
		<form onSubmit={submit} className="grid gap-4">
			<label>Email<input className="block w-full rounded border p-2" type="email" name="email" required autoComplete="username" /></label>
			<label>Mật khẩu<input className="block w-full rounded border p-2" type="password" name="password" required autoComplete="current-password" /></label>
			{error && <p role="alert">{error}</p>}
			<Button disabled={busy}>{busy ? "Đang đăng nhập…" : "Đăng nhập"}</Button>
		</form>
	</main>;
}
export function AdminAccess({ children }) {
	const session = useSession();
	const matches = useMatches();
	if (!session) return <Login />;
	if (matches.some(({handle}) => handle?.roles && !handle.roles.includes(session.user.role))) {
		return <main className="mx-auto max-w-xl space-y-4 p-8"><h1 className="text-xl font-bold">Bạn không có quyền truy cập trang này</h1>
			<Link to={matches[0]?.handle?.roles?.includes(session.user.role) ? "/admin" : "/"}>Quay về tổng quan</Link> <Button onClick={() => signOut()}>Đăng xuất</Button></main>;
	}
	return children;
}
