# SePay VietQR preparation

This configures **VietQR bank transfer to a linked account, confirmed by a signed SePay webhook**. The payment service still defaults to `PAYMENT_PROVIDER=mock`; switch to `sepay` for the local Test mode simulation after the webhook secret and bank details are set and migrations are applied. Automatic refunds are not available for this account type.

Keep all SePay credentials in server-side `.env` files, never in `client/.env` or a `VITE_*` variable. The root `.env.example` is for Docker Compose; `services/payment/.env.example` is for running the payment service on its own. Fill the matching *real, ignored* `.env` file yourself. Do not commit it or share token/secret values.

## 1. Create a Test mode bank account

In [my.sepay.vn](https://my.sepay.vn), enable **Test mode**, then open **Test mode → Tài khoản ngân hàng → Thêm tài khoản**. Choose a bank and account type. SePay creates a test account number; no real money moves through this account. If the chosen bank/account receives transfers through a virtual account, open that account's **Tài khoản ảo (VA)** tab and use **Thêm VA**. See [Test mode bank accounts](https://developer.sepay.vn/vi/tien-ich-khac/test-mode/tai-khoan-ngan-hang) and [Test mode VA](https://developer.sepay.vn/vi/tien-ich-khac/test-mode/tao-va).

Record the selected bank code/short name and main account number for the matching environment. `SEPAY_VA_NUMBER` is only for an **official VA number** if transfers must go to a VA; the eventual VietQR must then target that VA. Keep the main account number separately for account identification. A content-based VA uses a different memo format (`TKP` + VA code) and needs separate checkout/matching support; choose a direct-receiving account or official VA for this planned integration.

## 2. Create a Test mode API Access token

Open **Test mode → API Access → + Thêm API**, enter a recognizable name, leave it active, and copy the API Token immediately; SePay shows it fully only once. Put it in `SEPAY_API_TOKEN` in the payment service's private environment. Test mode and Live tokens are separate. The token is intended for account lookup, reconciliation, and any later refund API work; it is **not** the webhook authentication secret. See [Test mode API Access](https://developer.sepay.vn/vi/tien-ich-khac/test-mode/api-access).

To get `SEPAY_BANK_ACCOUNT_ID`, call `GET https://userapi-sandbox.sepay.vn/v2/bank-accounts` with your Test mode bearer token **from your own terminal** and select the `id` of the account whose `account_number` matches step 1. Do not paste the response or token into chat. The [bank account list API](https://developer.sepay.vn/vi/sepay-api/v2/tai-khoan-ngan-hang/danh-sach) also returns the bank short name/BIN needed for VietQR.

## 3. Set the payment code structure

The current app generates an eight-character uppercase booking code. The planned transfer memo is `SR` plus that code, for example `SRABCDEFGH` (illustrative only). In **Test mode → Cấu hình**, enable **Nhận diện mã thanh toán** and add an active structure with prefix `SR`, suffix minimum `8`, suffix maximum `8`, and character type **Số và chữ**. Set `SEPAY_PAYMENT_CODE_PREFIX=SR`. This preserves the existing displayed booking code; the payment service will later map the extracted `SR<booking-code>` to the booking. See [Test mode payment-code configuration](https://developer.sepay.vn/vi/tien-ich-khac/test-mode/cau-hinh).

## 4. Prepare the incoming webhook

For a local simulation **before deployment**, you can use either SePay CLI or an existing ngrok tunnel. Open **Test mode → Tích hợp Webhook → Thêm webhook**. With ngrok, choose **Gửi tới URL của tôi** and enter `https://<your-ngrok-host>/payments/webhooks/sepay`; with CLI, choose **Nhận qua SePay CLI** and leave the URL empty. Configure **Tiền vào**, **JSON**, and the account and VA that receive the simulated payment. Turn on **Dùng để xác thực thanh toán** for the ngrok webhook; SePay hides this toggle for CLI-only webhooks, but the app still verifies HMAC and matches the booking, account, VA and amount. Leave **Chỉ gửi khi có mã thanh toán** off and **Lọc theo mã thanh toán** empty so unmatched transfers remain visible for reconciliation. Under **Bảo mật**, select **HMAC-SHA256** and put the same **Secret Key** into the local payment service's `SEPAY_WEBHOOK_SECRET`. See [Test mode webhook setup](https://developer.sepay.vn/vi/tien-ich-khac/test-mode/tao-webhook).

After deploying the payment service, create a **separate** webhook with **Gửi tới URL của tôi** and **Dùng để xác thực thanh toán** enabled. Use `https://pay.starreel.duckdns.org/payments/webhooks/sepay` if that is the actual public `PAY_DOMAIN`; otherwise replace the host. Set **Tiền vào**, **JSON**, **Tự động gửi lại khi server trả lỗi**, the receiving account/VA and **HMAC-SHA256**. Set the deployed payment service's `SEPAY_WEBHOOK_SECRET` to this webhook's secret. Do not register a localhost URL as a direct callback. `/api/webhooks/payment` is a separate internal callback from the payment service to Core API.

`SEPAY_WEBHOOK_SECRET` must be distinct from the existing `WEBHOOK_HMAC_SECRET`. SePay signs `{timestamp}.{raw_body}` and sends `X-SePay-Signature` and `X-SePay-Timestamp`; the app's existing internal webhook has a different signature format. The handler verifies SePay's signature on raw request bytes before processing the event. See [webhook authentication](https://developer.sepay.vn/vi/sepay-webhooks/xac-thuc).

## 5. Fill the environment variables

| Variable | Value/source | Required for planned flow |
| --- | --- | --- |
| `SEPAY_ENV` | `sandbox` for Test mode; later use `production` with separate Live credentials | Yes |
| `SEPAY_BANK_ACCOUNT_ID` | `id` of the linked account from the Test mode bank-account API | For reconciliation |
| `SEPAY_BANK_CODE` | Bank short name or BIN for the selected account/VietQR | Yes |
| `SEPAY_BANK_ACCOUNT_NUMBER` | Main account number shown under **Tài khoản ngân hàng** | Yes |
| `SEPAY_VA_NUMBER` | Official receiving VA number under **Tài khoản ảo**, if required | Conditional |
| `SEPAY_PAYMENT_CODE_PREFIX` | `SR`, matching step 3 | Yes |
| `SEPAY_WEBHOOK_SECRET` | HMAC **Secret Key** from the webhook targeting this environment | Yes, including local CLI simulation |
| `SEPAY_API_TOKEN` | Test mode **API Access** token from step 2 | For reconciliation |
| `SEPAY_RECONCILE_INTERVAL_MS` | Periodic API v2 reconciliation, default `120000` (2 minutes); `0` disables it | Recommended |

The root Compose file injects these variables into the payment container and applies pending payment migrations on startup. Set `PAYMENT_PROVIDER=sepay`, then recreate the payment service. The checkout URL displays the VietQR image, exact amount and `SR<booking-code>` memo. A transfer confirms the booking only when its signed event matches the configured receiving account/VA, payment code, exact amount, and a still-pending booking. The payment service also polls SePay API v2 for missed webhook transactions. Transactions that cannot be matched stay in `sepay_webhook_events` or `sepay_api_transactions` for manual review; never treat a bank transfer as automatically refundable.

## 6. Test locally, then prepare Live separately

Set `PAYMENT_PROVIDER=sepay`, `SEPAY_ENV=sandbox` and `PUBLIC_PAYMENT_URL=http://localhost:3001` in the root private `.env`, and start the local stack with `docker compose up -d --build`; Compose applies migrations on startup. Use the local frontend pointed at the local API. Keep the local payment service on port 3001 (or replace the port below if `PAYMENT_PORT` differs).

For **ngrok**, run `ngrok http 3001` in another terminal, keep it running, and copy its public HTTPS hostname into the Test mode webhook URL from step 4. Update that URL if ngrok assigns a different hostname on restart. For **SePay CLI**, install it using the [official guide](https://developer.sepay.vn/vi/agents/cli/cai-dat) if needed, run `sepay login`, then run the command copied from the CLI-only webhook in SePay with the full local route:

```bash
sepay webhook listen --webhook <webhook-xid-from-Test-mode> --forward localhost:3001/payments/webhooks/sepay
```

With CLI, check that it reports `Listening for sandbox events` and that the receiving account/VA is covered. Create a **new pending booking** in the local app and note the exact QR amount and `SR<booking-code>` memo. Use **Test mode → Mô phỏng giao dịch** to send **Tiền vào** for the selected account/VA with those exact values before the booking expires. Check **Lịch sử gửi** for the ngrok webhook or the CLI output for HTTP 200; the booking should become paid. Try a new booking with the wrong amount and one with an expired booking: neither may become paid. A 401 indicates a mismatched HMAC secret; 503 indicates the SePay provider is disabled, required configuration is missing, or the internal Core API delivery failed. The generic **Gửi thử** payload is not a substitute for a matching simulated transaction. Neither local method proves that the production URL or Live bank account is configured. See [local webhook forwarding](https://developer.sepay.vn/vi/agents/cli/webhook-listen), [transaction simulation](https://developer.sepay.vn/vi/tien-ich-khac/test-mode/mo-phong-giao-dich) and [Test mode VietQR simulation](https://developer.sepay.vn/vi/tien-ich-khac/test-mode/mo-phong-tao-ma-vietqr).

For go-live, link and verify the **real** receiving bank account, create a separate Live API Access token and webhook with its own HMAC secret, configure the same `SR` payment-code structure in Live, and use `SEPAY_ENV=production` with Live values only. Test one small real transfer and monitor webhook failures and transaction reconciliation before opening payment to customers. See [Live webhook setup](https://developer.sepay.vn/vi/sepay-webhooks/tao-webhook) and [reconciliation guidance](https://developer.sepay.vn/vi/sepay-webhooks/doi-soat-giao-dich).

## 7. Handle cancellations and manual refunds

With `PAYMENT_PROVIDER=sepay`, the payment service rejects automatic refund requests with `REFUND_UNAVAILABLE` instead of recording a fake refund. Once the Core API migration `20261229000000_add_manual_refunds.js` is applied, an eligible customer can still cancel a paid booking from ticket lookup or booking history. The booking and ticket become cancelled and the seats are released. The calculated refund remains **pending** (`refund_amount > 0`, `refunded_at = NULL`); no bank transfer has happened yet. The customer sees this state on the ticket and in the cancellation email.

For an actual refund, cinema staff must open **Quản trị → Quản lý đặt chỗ**, filter **Hoàn tiền: Chờ hoàn tiền**, open the booking, verify the customer's contact and receiving bank details directly with them, and make the bank transfer outside StarReel. Only **after** the transfer succeeds should staff enter the bank transaction reference and select **Ghi nhận hoàn tiền → Xác nhận đã hoàn**. This records who confirmed it and when, moves the booking to **Hoàn tiền: Đã hoàn tiền**, and changes the customer's visible state to completed. The button only records a completed transfer; it does not send money. Reconcile pending records and bank statements regularly, and do not mark a real refund complete based only on a transfer request.

For a demonstration without sending money, set `REFUND_DEMO_MODE=true` on the **Core API**. Both `docker-compose.yml` and `docker/compose.prod.yml` currently enable it. Admin booking detail then offers **Tạo mã hoàn tiền demo** beside the reference field. It creates a `DEMO-...` reference, and the two-step confirmation updates the booking to a completed refund just like a real confirmation. Customer views display the completed refund state, although no money moved in the demo. The API rejects `DEMO-` references when demo mode is disabled. A generated code is only a demo reference, not a bank-transfer receipt.

SePay's real refund API supports only eligible VietinBank business accounts; even a successful sandbox refund does not establish Live eligibility. See [SePay refund availability](https://developer.sepay.vn/vi/sepay-api/v2/hoan-tien).
