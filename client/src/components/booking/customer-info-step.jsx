import { ArrowLeft, ArrowRight, UserCheck, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useBooking } from "@/features/booking/use-booking";
import { useSession } from "@/lib/session";

const inputClass =
  "min-h-11 w-full rounded-lg border border-input bg-background px-3 text-sm outline-none transition-colors focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 aria-invalid:border-destructive";

export function CustomerInfoStep() {
  const { state, updateCustomerField, prevStep, nextStep } = useBooking();
  const session = useSession();
  const { customer, customerErrors } = state;

  function handleSubmit(event) {
    event.preventDefault();
    nextStep();
  }

  return (
    <section aria-labelledby="customer-step-heading" className="flex flex-col gap-5 rounded-2xl border bg-card p-5 sm:p-6">
      <div>
        <h2 id="customer-step-heading" className="text-xl font-semibold tracking-tight">
          Bước 2: Thông tin khách hàng
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Vé điện tử kèm mã QR và mã đặt chỗ sẽ được gửi tới email bạn cung cấp.
        </p>
      </div>

      <div className="flex items-center gap-2 rounded-xl border bg-secondary/60 px-4 py-3 text-sm text-secondary-foreground">
        {session?.user ? (
          <>
            <UserCheck aria-hidden="true" className="size-4 shrink-0 text-primary" />
            <span>
              Đang sử dụng thông tin tài khoản{" "}
              <strong>{session.user.full_name || session.user.email}</strong> (bạn vẫn có thể chỉnh sửa bên dưới).
            </span>
          </>
        ) : (
          <>
            <UserRound aria-hidden="true" className="size-4 shrink-0 text-primary" />
            <span>Đặt vé khách vãng lai — không cần đăng nhập tài khoản.</span>
          </>
        )}
      </div>

      <form noValidate onSubmit={handleSubmit} className="grid gap-4">
        <div className="grid gap-1.5">
          <label htmlFor="booking-full-name" className="text-sm font-medium">
            Họ và tên <span aria-hidden="true" className="text-destructive">*</span>
          </label>
          <input
            id="booking-full-name"
            name="fullName"
            type="text"
            autoComplete="name"
            maxLength={100}
            placeholder="Nguyễn Văn A"
            value={customer.fullName}
            onChange={(event) => updateCustomerField("fullName", event.target.value)}
            aria-required="true"
            aria-invalid={Boolean(customerErrors.fullName)}
            aria-describedby={customerErrors.fullName ? "booking-full-name-error" : undefined}
            className={inputClass}
          />
          {customerErrors.fullName && (
            <p id="booking-full-name-error" role="alert" className="text-sm text-destructive">
              {customerErrors.fullName}
            </p>
          )}
        </div>

        <div className="grid items-start gap-1.5 sm:grid-cols-2 sm:gap-4">
          <div className="grid gap-1.5">
            <label htmlFor="booking-email" className="text-sm font-medium">
              Email nhận vé <span aria-hidden="true" className="text-destructive">*</span>
            </label>
            <input
              id="booking-email"
              name="email"
              type="email"
              autoComplete="email"
              maxLength={254}
              placeholder="khachhang@example.com"
              value={customer.email}
              onChange={(event) => updateCustomerField("email", event.target.value)}
              aria-required="true"
              aria-invalid={Boolean(customerErrors.email)}
              aria-describedby={customerErrors.email ? "booking-email-error" : undefined}
              className={inputClass}
            />
            {customerErrors.email && (
              <p id="booking-email-error" role="alert" className="text-sm text-destructive">
                {customerErrors.email}
              </p>
            )}
          </div>

          <div className="grid gap-1.5">
            <label htmlFor="booking-phone" className="text-sm font-medium">
              Số điện thoại <span aria-hidden="true" className="text-destructive">*</span>
            </label>
            <input
              id="booking-phone"
              name="phone"
              type="tel"
              autoComplete="tel"
              maxLength={20}
              placeholder="0901234567"
              value={customer.phone}
              onChange={(event) => updateCustomerField("phone", event.target.value)}
              aria-required="true"
              aria-invalid={Boolean(customerErrors.phone)}
              aria-describedby={customerErrors.phone ? "booking-phone-error" : undefined}
              className={inputClass}
            />
            {customerErrors.phone && (
              <p id="booking-phone-error" role="alert" className="text-sm text-destructive">
                {customerErrors.phone}
              </p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
          <Button type="button" variant="outline" onClick={prevStep}>
            <ArrowLeft aria-hidden="true" data-icon="inline-start" />
            Quay lại chọn bắp nước
          </Button>
          <Button type="submit">
            Xem tóm tắt đơn
            <ArrowRight aria-hidden="true" data-icon="inline-end" />
          </Button>
        </div>
      </form>
    </section>
  );
}
