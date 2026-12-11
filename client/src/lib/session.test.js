import { afterEach, expect, it, vi } from "vitest";
import { api, ApiError } from "./api-client";
import { adminRequest, signIn, signOut, sessionExpired } from "./session";
vi.mock("./api-client", async original => ({ ...await original(), api: vi.fn() }));
afterEach(() => { signOut(); vi.resetAllMocks(); vi.useRealTimers(); });

async function login(role, ttl = 900) {
	api.mockResolvedValueOnce({access_token:"fixture",expires_in:ttl}).mockResolvedValueOnce({id:1,role});
	await signIn("sample@example.invalid","fixture");
	expect(api).toHaveBeenCalledWith("/auth/me",{token:"fixture"});
}
it.each(["customer","staff","manager"])("rejects admin writes for %s",async role=>{
	await login(role);
	await expect(adminRequest("/combos",{method:"POST"})).rejects.toMatchObject({status:403});
	expect(api).toHaveBeenCalledTimes(2);
});
it("attaches session credentials and expires on a backend 401",async()=>{
	await login("admin");
	api.mockRejectedValueOnce(new ApiError(401,{}));
	await expect(adminRequest("/combos",{method:"POST"})).rejects.toMatchObject({status:401});
	expect(api).toHaveBeenLastCalledWith("/combos",{method:"POST",token:"fixture"});
	expect(sessionExpired()).toBe(true);
	await expect(adminRequest("/combos",{})).rejects.toMatchObject({status:403});
});
it("keeps the session on 403 and clears it at expiration",async()=>{
	vi.useFakeTimers();
	await login("admin",2);
	api.mockRejectedValueOnce(new ApiError(403,{}));
	await expect(adminRequest("/combos",{})).rejects.toMatchObject({status:403});
	expect(sessionExpired()).toBe(false);
	vi.advanceTimersByTime(2000);
	expect(sessionExpired()).toBe(true);
});
