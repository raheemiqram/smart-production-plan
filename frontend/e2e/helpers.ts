import { expect, type APIRequestContext, type Page } from "@playwright/test";

export const API = process.env.E2E_API_URL || "http://localhost:8000/api/v1";
export const PASSWORD = "Password@123";
export const PLATFORM = { email: "admin@devplanner.io", password: "Admin@12345" };
export const user = (role: string, company = "furniture") => `${role}@${company}.demo`;

export type Tokens = { access_token: string; refresh_token: string };

const cache = new Map<string, Tokens>();

/** Logs in through the API (avoids the UI login rate limit) and caches tokens per user. */
export async function apiLogin(request: APIRequestContext, email: string, password = PASSWORD): Promise<Tokens> {
  const hit = cache.get(email);
  if (hit) return hit;
  const res = await request.post(`${API}/auth/login`, { data: { email, password } });
  expect(res.status(), `login ${email}: ${await res.text()}`).toBe(200);
  const t = (await res.json()) as Tokens;
  cache.set(email, t);
  return t;
}

/** Opens the app already signed in as `email` by seeding the token storage. */
export async function signIn(page: Page, email: string, password = PASSWORD) {
  const t = await apiLogin(page.request, email, password);
  await page.addInitScript(([a, r]) => {
    localStorage.setItem("dp.access", a);
    localStorage.setItem("dp.refresh", r);
  }, [t.access_token, t.refresh_token]);
}

export async function apiGet<T>(request: APIRequestContext, email: string, path: string, password = PASSWORD): Promise<T> {
  const t = await apiLogin(request, email, password);
  const res = await request.get(`${API}${path}`, { headers: { Authorization: `Bearer ${t.access_token}` } });
  expect(res.ok(), `${path}: ${await res.text()}`).toBeTruthy();
  return (await res.json()) as T;
}

/** UI login through the real form. */
export async function uiLogin(page: Page, email: string, password = PASSWORD) {
  await page.goto("/login");
  await page.getByLabel("Work email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign In" }).click();
}

export const stamp = () => Date.now().toString(36);
