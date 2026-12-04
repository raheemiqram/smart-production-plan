import { expect, test } from "@playwright/test";
import { apiGet, signIn, user } from "./helpers";

type Page<T> = { items: T[]; total: number };
type Named = { id: string; name: string; code?: string };

test("furniture planner never sees steel company data", async ({ page }) => {
  const steelProducts = await apiGet<Page<Named>>(page.request, user("planner", "steel"), "/planning/products?limit=500");
  const steelMachines = await apiGet<Page<Named>>(page.request, user("planner", "steel"), "/planning/machines?limit=500");
  const furnProducts = await apiGet<Page<Named>>(page.request, user("planner"), "/planning/products?limit=500");
  expect(steelProducts.items.length).toBeGreaterThan(0);

  // API: furniture lists never contain steel ids.
  const furnIds = new Set(furnProducts.items.map((p) => p.id));
  for (const p of steelProducts.items) expect(furnIds.has(p.id)).toBeFalsy();

  // UI: names unique to steel never appear in the furniture workspace.
  const furnNames = new Set(furnProducts.items.map((p) => p.name));
  const steelOnly = steelProducts.items.map((p) => p.name).filter((n) => !furnNames.has(n));
  expect(steelOnly.length).toBeGreaterThan(0);

  await signIn(page, user("planner"));
  await page.goto("/products");
  await expect(page.getByTestId("topbar-company")).toContainText("Moratuwa Furniture Works");
  await expect(page.getByRole("row").nth(1)).toBeVisible();
  const productsText = await page.locator("main").innerText();
  for (const n of steelOnly) expect(productsText).not.toContain(n);

  await page.goto("/resources");
  await expect(page.getByRole("row").nth(1)).toBeVisible();
  const resourcesText = await page.locator("main").innerText();
  const furnMachines = await apiGet<Page<Named>>(page.request, user("planner"), "/planning/machines?limit=500");
  const furnMachineNames = new Set(furnMachines.items.map((m) => m.name));
  for (const m of steelMachines.items.filter((x) => !furnMachineNames.has(x.name))) expect(resourcesText).not.toContain(m.name);

  // Direct navigation to a steel product id must not reveal it.
  const res = await page.request.get(`/api/v1/planning/products/${steelProducts.items[0].id}`, {
    headers: { Authorization: `Bearer ${await page.evaluate(() => localStorage.getItem("dp.access"))}` },
  });
  expect(res.status()).toBe(404);
});
