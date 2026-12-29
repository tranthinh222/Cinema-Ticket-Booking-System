const messages = {
  INVALID_CREDENTIALS: "Email hoặc mật khẩu chưa đúng.",
  INVALID_GOOGLE_TOKEN: "Phiên đăng nhập Google không hợp lệ hoặc đã hết hạn. Vui lòng thử lại.",
  GOOGLE_ACCOUNT_MISMATCH: "Email này đã liên kết với một tài khoản Google khác.",
  GOOGLE_LINK_REQUIRES_PASSWORD: "Email này đã có tài khoản. Vui lòng đăng nhập bằng email và mật khẩu.",
  GOOGLE_CUSTOMER_ONLY: "Đăng nhập Google chỉ dành cho tài khoản khách hàng.",
  GOOGLE_LOGIN_NOT_CONFIGURED: "Đăng nhập Google hiện chưa sẵn sàng. Vui lòng thử lại sau.",
  EMAIL_NOT_VERIFIED: "Email chưa được xác thực. Vui lòng mở liên kết trong email đã nhận.",
  ACCOUNT_DISABLED: "Tài khoản đã bị khóa. Vui lòng liên hệ rạp để được hỗ trợ.",
  ACCOUNT_LOCKED: "Tài khoản tạm khóa do nhập sai nhiều lần. Vui lòng thử lại sau 15 phút hoặc đặt lại mật khẩu.",
  EMAIL_TAKEN: "Email này đã được đăng ký.",
  INVALID_CURRENT_PASSWORD: "Mật khẩu hiện tại chưa đúng.",
  INVALID_RESET_TOKEN: "Liên kết đặt lại mật khẩu sai, đã dùng hoặc đã quá 30 phút.",
  VALIDATION_ERROR: "Thông tin chưa hợp lệ. Vui lòng kiểm tra lại.",
};

/** Vietnamese message for an auth API failure; never shows raw server text. */
export function authErrorMessage(error) {
  if (error?.status === 429) return "Bạn thao tác quá nhanh. Vui lòng thử lại sau ít phút.";
  return messages[error?.data?.code] ?? "Không thể kết nối. Vui lòng thử lại.";
}
