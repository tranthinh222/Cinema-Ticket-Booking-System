// @vitest-environment jsdom
import { useState } from "react";
import { afterEach, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { DateInput } from "./date-input";

afterEach(cleanup);

function DateField({ type = "date", initial = "" }) {
  const [value, setValue] = useState(initial);
  return <>
    <label>Ngày thử nghiệm
      <DateInput type={type} value={value} onChange={(event) => setValue(event.target.value)} />
    </label>
    <output data-testid="api-value">{value}</output>
  </>;
}

it("hiển thị ngày kiểu Việt và giữ giá trị ISO cho bộ lọc API", () => {
  render(<DateField initial="2026-12-20" />);
  const input = screen.getByRole("textbox", { name: "Ngày thử nghiệm" });
  expect(input.value).toBe("20/12/2026");
  fireEvent.change(input, { target: { value: "21/12/2026" } });
  expect(screen.getByTestId("api-value").textContent).toBe("2026-12-21");
  fireEvent.change(input, { target: { value: "31/02/2026" } });
  expect(screen.getByTestId("api-value").textContent).toBe("2026-12-21");
});

it("giữ ngày giờ local khi quản trị nhập giờ bắt đầu", () => {
  render(<DateField type="datetime-local" />);
  const input = screen.getByRole("textbox", { name: "Ngày thử nghiệm" });
  fireEvent.change(input, { target: { value: "2027-01-02T09:30" } });
  expect(input.value).toBe("02/01/2027 09:30");
  expect(screen.getByTestId("api-value").textContent).toBe("2027-01-02T09:30");
});
