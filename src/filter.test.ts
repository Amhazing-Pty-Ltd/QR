import { describe, expect, it } from "vitest";
import type { SavedCode } from "../shared/types";
import { filterCodes } from "./components/SavedCodes";

const code = (label: string, url: string): SavedCode => ({ id: label, label, url, createdAt: "", updatedAt: "", share: null });
const codes = [code("Cafe menu", "https://example.com/menu"), code("Farm gate", "https://wildtree.example/gate"), code("Menu (old)", "https://old.example/m")];

describe("filterCodes", () => {
  it("matches label or address, any case", () => {
    expect(filterCodes(codes, "MENU").map((c) => c.label)).toEqual(["Cafe menu", "Menu (old)"]);
    expect(filterCodes(codes, "wildtree").map((c) => c.label)).toEqual(["Farm gate"]);
  });
  it("needs every word, in any order", () => {
    expect(filterCodes(codes, "old menu").map((c) => c.label)).toEqual(["Menu (old)"]);
    expect(filterCodes(codes, "menu farm")).toEqual([]);
  });
  it("an empty or blank query shows everything", () => {
    expect(filterCodes(codes, "   ")).toBe(codes);
  });
});
