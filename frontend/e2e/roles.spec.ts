import { expect, test } from "@playwright/test";
import { PLATFORM, uiLogin, user } from "./helpers";

const nav = (page: import("@playwright/test").Page) => page.getByRole("complementary", { name: "Main navigation" });

const CASES = [
  { email: user("planner"), home: /\/dashboard$/, heading: "Production Overview", links: ["Production Orders", "Schedule Optimisation", "What-if Scenarios"], hidden: ["User Management", "Pending Approvals"] },
  { email: user("manager"), home: /\/dashboard$/, heading: "Manager Decision Centre", links: ["Pending Approvals", "Reports & KPIs"], hidden: ["Schedule Optimisation", "User Management"] },
  { email: user("supervisor"), home: /\/dashboard$/, heading: "Good", links: ["Approved Schedule", "Report Exception"], hidden: ["Production Orders", "Schedule Optimisation"] },
  { email: user("admin"), home: /\/dashboard$/, heading: "Admin", links: ["User Management", "Configuration", "Audit Log"], hidden: ["Schedule Optimisation", "Pending Approvals"] },
];

for (const c of CASES) {
  test(`${c.email} lands on the role dashboard with the right navigation`, async ({ page }) => {
    await uiLogin(page, c.email);
    await expect(page).toHaveURL(c.home);
    await expect(page.getByRole("heading", { level: 1 })).toContainText(c.heading);
    for (const l of c.links) await expect(nav(page).getByRole("link", { name: l })).toBeVisible();
    for (const l of c.hidden) await expect(nav(page).getByRole("link", { name: l })).toHaveCount(0);
    await expect(page.getByTestId("topbar-company")).toContainText("Moratuwa Furniture Works");
  });
}

test("platform admin lands on the companies console", async ({ page }) => {
  await uiLogin(page, PLATFORM.email, PLATFORM.password);
  await expect(page).toHaveURL(/\/platform$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Companies");
  await expect(nav(page).getByRole("link", { name: "Platform Audit" })).toBeVisible();
  await expect(nav(page).getByRole("link", { name: "Production Orders" })).toHaveCount(0);
});

test("wrong password shows an error and stays on login", async ({ page }) => {
  await uiLogin(page, user("planner", "bakery"), "Wrong@12345");
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(page).toHaveURL(/\/login/);
});
