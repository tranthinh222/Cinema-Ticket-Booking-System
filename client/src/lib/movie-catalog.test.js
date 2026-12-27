import { describe, expect, it } from "vitest";
import { safeMovieImageUrl } from "./movie-catalog";

describe("movie media URLs", () => {
  it("rejects executable and data URLs from server-provided poster fields", () => {
    expect(safeMovieImageUrl("javascript:alert(1)")).toBeNull();
    expect(safeMovieImageUrl("data:image/svg+xml,<svg onload=alert(1)>")).toBeNull();
    expect(safeMovieImageUrl("https://res.cloudinary.com/example/poster.jpg")).toBe("https://res.cloudinary.com/example/poster.jpg");
  });
});
