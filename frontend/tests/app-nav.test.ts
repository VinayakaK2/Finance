import { describe, expect, it } from "vitest";
import { NAV_ITEMS } from "@/components/layout/AppShell";

describe("AppShell navigation constraint", () => {
  it("exposes EXACTLY 6 primary navigation items with no People Management or Completed Loans nav item", () => {
    expect(NAV_ITEMS).toHaveLength(6);
    const labels = NAV_ITEMS.map((item) => item.label);
    expect(labels).toEqual([
      "Dashboard",
      "Daily Collection",
      "All Loans",
      "Ledger",
      "Reports",
      "Settings",
    ]);
    expect(labels.some((l) => /people/i.test(l))).toBe(false);
    expect(labels.some((l) => /completed/i.test(l))).toBe(false);
  });
});
