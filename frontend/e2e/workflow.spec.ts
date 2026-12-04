import { expect, test } from "@playwright/test";
import { apiGet, signIn, user } from "./helpers";

type Detail = { id: string; version: number; status: string; items: { id: string; status: string; order_code: string; operation_name: string }[] };

test.describe.serial("plan → approve → publish → execute", () => {
  let scheduleId = "";
  let version = 0;

  test("planner runs an optimisation and submits the candidate", async ({ page }) => {
    await signIn(page, user("planner"));
    await page.goto("/schedule");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.getByRole("button", { name: "Generate Schedule" }).first().click();
    await page.waitForURL(/\/schedules\/[0-9a-f-]{36}/, { timeout: 100_000 });
    scheduleId = page.url().split("/schedules/")[1].split(/[?#]/)[0];
    await expect(page.getByTestId("gantt")).toBeVisible();
    await page.getByRole("button", { name: "Submit for Approval" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Planner comments (optional)").fill("E2E: please review");
    await dialog.getByRole("button", { name: "Submit for Approval" }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByText("Pending approval").first()).toBeVisible();
    const s = await apiGet<Detail>(page.request, user("planner"), `/schedules/${scheduleId}`);
    expect(s.status).toBe("pending_approval");
    version = s.version;
  });

  test("manager approves and publishes the submitted version", async ({ page }) => {
    test.skip(!scheduleId, "needs the submitted schedule");
    await signIn(page, user("manager"));
    await page.goto(`/approvals?id=${scheduleId}`);
    await page.getByRole("button", { name: `Approve Version ${version}` }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("Approve and publish schedule?");
    await dialog.getByRole("button", { name: "Approve & Publish" }).click();
    await expect(page.getByText("approved and published successfully")).toBeVisible();
    const s = await apiGet<Detail>(page.request, user("manager"), `/schedules/${scheduleId}`);
    expect(s.status).toBe("published");
  });

  test("supervisor sees the published schedule and updates an operation", async ({ page }) => {
    test.skip(!scheduleId, "needs the published schedule");
    await signIn(page, user("supervisor"));
    await page.goto("/published-schedule");
    await expect(page.getByText(`v${version}`).first()).toBeVisible();
    const card = page.getByTestId("published-items").getByRole("button").first();
    await expect(card).toBeVisible();
    await card.click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("Update operation status");
    await dialog.getByLabel("Status").selectOption("in_progress");
    await dialog.getByRole("button", { name: "Save Update" }).click();
    await expect(dialog).toBeHidden();
    const s = await apiGet<Detail>(page.request, user("supervisor"), "/schedules/published");
    expect(s.id).toBe(scheduleId);
    expect(s.items.some((i) => i.status === "in_progress")).toBeTruthy();
    await expect(page.getByTestId("published-items").getByText("In progress").first()).toBeVisible();
  });
});
