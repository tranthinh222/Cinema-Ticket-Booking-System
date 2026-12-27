import { describe, expect, it } from "vitest";
import { loginSchema, registerSchema, toRegisterBody } from "./schemas";

const valid = { full_name: " Nguyễn Văn A ", email: "A@Example.com", phone: "", password: "Cinema@123", confirm_password: "Cinema@123" };
const errorPaths = (value) => registerSchema.safeParse(value).error?.issues.map(({ path }) => path[0]) ?? [];

describe("auth schemas", () => {
  it("normalizes the sign-up values and drops fields the API refuses", () => {
    expect(toRegisterBody(registerSchema.parse(valid))).toEqual({ full_name: "Nguyễn Văn A", email: "a@example.com", password: "Cinema@123" });
    expect(toRegisterBody(registerSchema.parse({ ...valid, phone: "0900000001" })).phone).toBe("0900000001");
  });
  it.each([
    ["full_name", "  "],
    ["email", "bad"],
    ["phone", "123"],
    ["password", "1234567"],
    ["confirm_password", "Other@123"],
  ])("rejects an invalid %s", (field, value) => {
    expect(errorPaths({ ...valid, [field]: value })).toContain(field);
  });
  it("counts password bytes like bcrypt", () => {
    const password = "x".repeat(73);
    expect(errorPaths({ ...valid, password, confirm_password: password })).toEqual(["password"]);
  });
  it("only accepts keyboard characters in a new password", () => {
    for (const password of ["mậtkhẩu123", "Cinema🎬123"]) {
      expect(errorPaths({ ...valid, password, confirm_password: password })).toEqual(["password"]);
    }
    expect(errorPaths({ ...valid, password: "Cinema@123 !", confirm_password: "Cinema@123 !" })).toEqual([]);
  });
  it("only requires a non-empty password to sign in", () => {
    expect(loginSchema.safeParse({ email: "a@example.com", password: "x" }).success).toBe(true);
    expect(loginSchema.safeParse({ email: "a@example.com", password: "" }).success).toBe(false);
  });
});
