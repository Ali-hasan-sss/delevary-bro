import { describe, expect, it } from "vitest";
import { pageWindow } from "./page.js";

describe("pageWindow", () => {
  it("moves an overshot page back onto the last page", () => {
    const window = pageWindow(25, 9, 20);
    expect(window.meta).toEqual({
      page: 2,
      pageSize: 20,
      total: 25,
      pageCount: 2,
    });
    expect(window.skip).toBe(20);
  });

  it("keeps an empty list on the first page", () => {
    const window = pageWindow(0, 3, 20);
    expect(window.meta.page).toBe(1);
    expect(window.meta.pageCount).toBe(1);
    expect(window.skip).toBe(0);
  });
});
