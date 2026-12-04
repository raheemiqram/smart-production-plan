import { expect, test } from "@playwright/test";
import { PLATFORM, signIn, stamp, uiLogin } from "./helpers";

test("platform admin creates a company and its admin can sign in", async ({ page, browser }) => {
  const id = stamp();
  const company = `E2E Works ${id}`;
  const adminEmail = `owner.${id}@e2e.example.com`;
  const password = "Owner@12345";

  await signIn(page, PLATFORM.email, PLATFORM.password);
  await page.goto("/platform");
  await page.getByRole("button", { name: "Create Company" }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Company name").fill(company);
  await expect(dialog.getByLabel("Workspace code")).toHaveValue(`e2e-works-${id}`);
  await dialog.getByLabel("Full name").fill("E2E Owner");
  await dialog.getByLabel("Email").fill(adminEmail);
  await dialog.getByLabel("Initial password").fill(password);
  await dialog.getByRole("button", { name: "Create Company" }).click();
  await expect(dialog).toBeHidden({ timeout: 30_000 });
  await expect(page.getByRole("row").filter({ hasText: company })).toBeVisible();

  const ctx = await browser.newContext();
  const fresh = await ctx.newPage();
  await uiLogin(fresh, adminEmail, password);
  await expect(fresh).toHaveURL(/\/dashboard$/);
  await expect(fresh.getByTestId("topbar-company")).toContainText(company);
  await expect(fresh.getByRole("link", { name: "User Management" })).toBeVisible();
  await ctx.close();
});
