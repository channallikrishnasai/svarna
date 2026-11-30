import { expect, test } from "@playwright/test";

// The page works with its 3D layer off: the 3D library is blocked, and the Live Mirror still shows its lines.
// The customer page is opened with a DEMO exchange created through the same API the counter uses.
test("optional 3D: the customer page works when the 3D library cannot load", async ({ browser, request }) => {
  const signIn = await request.post("/api/setup", { data: { username: "owner1", password: "e2e-owner-pass-1" } });
  expect([200, 400, 409, 403].includes(signIn.status())).toBe(true);
  const login = await request.post("/api/login", { data: { username: "owner1", password: "e2e-owner-pass-1" } });
  expect(login.ok()).toBe(true);
  const t = await (await request.post("/api/tx", { data: { shop: "3D check · DEMO", refiningPaise: 100000, testingPaise: 50000 } })).json();
  const ev = (type: string, payload: unknown, token: string) =>
    request.post(`/api/tx/${t.txId}/events`, { headers: { "x-token": token }, data: { type, payload } });
  expect((await ev("MeasurementRecorded", { field: "gross", valueMg: 20000, source: "manual" }, t.jToken)).ok()).toBe(true);

  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, baseURL: "http://127.0.0.1:3900" });
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  // Block the three.js library and its addons: the page must not depend on them.
  await page.route(/\/vendor\/three\//, (route) => route.abort());
  await page.goto(`/c.html#tx=${t.txId}&t=${t.cToken}`);

  await expect(page.getByText("Gross weight").first()).toBeVisible({ timeout: 20_000 });
  expect(errors.filter((e) => !/three|THREE|scene/i.test(e))).toEqual([]);
  await ctx.close();
});

// The Passport and the receipt page also work with the 3D library blocked: their own scripts still run.
test("optional 3D: the Passport and receipt pages work when the 3D library cannot load", async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, baseURL: "http://127.0.0.1:3900" });
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route(/\/vendor\/three\//, (route) => route.abort());

  await page.goto("/passport.html");
  await expect(page.getByText("The first page is empty")).toBeVisible({ timeout: 20_000 });

  await page.goto("/receipt.html");
  await expect(page.locator("#file")).toBeAttached({ timeout: 20_000 });

  expect(errors.filter((e) => !/three|THREE|scene/i.test(e))).toEqual([]);
  await ctx.close();
});
