import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { renderWithIntl } from "./render-with-intl";
import LoadingState from "@/components/LoadingState";
import ErrorState from "@/components/ErrorState";

const appRoot = resolve(__dirname, "../app/[locale]");

describe("shared data page states (#2000)", () => {
  it.each(["inline", "block", "list", "card", "detail"] as const)(
    "announces the %s loading variant to assistive technology",
    (variant) => {
      renderWithIntl(<LoadingState variant={variant} />);
      expect(screen.getByRole("status")).toHaveAccessibleName(/loading/i);
    }
  );

  it("offers a retry action from the shared error state", () => {
    let retries = 0;
    renderWithIntl(
      <ErrorState message="Could not load data" onRetry={() => retries++} />
    );
    expect(screen.getByRole("alert")).toHaveTextContent("Could not load data");
    screen.getByRole("button", { name: /try again/i }).click();
    expect(retries).toBe(1);
  });

  it.each([
    "dashboard/user/page.tsx",
    "dashboard/settings/page.tsx",
    "dashboard/admin/categories/page.tsx",
    "curator/page.tsx",
    "settings/profile/page.tsx",
    "settings/notifications/page.tsx",
  ])("uses the shared loading state on %s", (page) => {
    const source = readFileSync(resolve(appRoot, page), "utf8");
    expect(source).toMatch(/<LoadingState\b/);
  });
});
