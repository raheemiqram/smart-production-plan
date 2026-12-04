import { expect, test } from "@playwright/test";
import { API, signIn, stamp, user } from "./helpers";

test("admin activates a registered user", async ({ page }) => {
  const email = `e2e.${stamp()}@example.com`;
  const res = await page.request.post(`${API}/auth/register`, {
    data: { full_name: "E2E Registrant", email, password: "Welcome@123", company_code: "moratuwa-furniture", requested_role: "supervisor" },
  });
  expect(res.status(), await res.text()).toBeLessThan(300);

  await signIn(page, user("admin"));
  await page.goto("/users?status=pending");
  const row = page.getByRole("row").filter({ hasText: email });
  await expect(row).toBeVisible();
  await row.getByRole("button", { name: "Activate" }).click();
  await expect(row.getByRole("button", { name: "Activate" })).toHaveCount(0);

  const login = await page.request.post(`${API}/auth/login`, { data: { email, password: "Welcome@123" } });
  expect(login.status()).toBe(200);
});

test("admin adds an AI provider and a failing connection test is reported", async ({ page }) => {
  const name = `E2E provider ${stamp()}`;
  await signIn(page, user("admin"));
  await page.goto("/configuration");
  const section = page.getByTestId("ai-providers");
  await section.getByRole("button", { name: "Add Provider" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Display name").fill(name);
  await dialog.getByLabel("Model").fill("gpt-4o-mini");
  const baseUrl = dialog.getByLabel("Base URL");
  if (await baseUrl.count()) await baseUrl.fill("http://127.0.0.1:9/v1");
  await dialog.getByLabel("API key").fill("sk-e2e-fake-key-000000000000");
  await dialog.getByRole("button", { name: "Save Provider" }).click();
  await expect(dialog).toBeHidden();

  const row = section.locator(".provider-row").filter({ hasText: name });
  await expect(row).toBeVisible();
  await expect(page.getByText("sk-e2e-fake-key-000000000000")).toHaveCount(0);
  await row.getByRole("button", { name: "Test Connection" }).click();
  await expect(row.getByRole("alert")).toContainText("Connection failed", { timeout: 60_000 });
});
