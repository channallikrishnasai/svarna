import { expect, type Page, type APIRequestContext } from "@playwright/test";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));

// DEMO owner for the test data folder only. The folder is e2e/.data and is not part of the app.
export const OWNER = { username: "owner1", password: "e2e-owner-pass-1" };
export const PHOTO = path.join(HERE, "fixtures", "hallmark-sample.jpg");

// Make sure an owner exists on the test server and sign in through the real sign-in page.
export async function signIn(page: Page, request: APIRequestContext) {
  await request.post("/api/setup", { data: OWNER }); // fails harmlessly if an owner already exists
  await page.goto("/login.html");
  await page.fill("#u", OWNER.username);
  await page.fill("#p", OWNER.password);
  const login = page.waitForResponse((r) => r.url().includes("/api/login"));
  await page.click("#go");
  expect((await login).ok(), "sign-in should succeed").toBe(true);
  await page.waitForURL(/console.html/, { timeout: 15_000 });
  if (!page.url().includes("#workspace")) await page.goto("/console.html#workspace");
  await expect(page.locator("#stepBody h2")).toBeVisible({ timeout: 15_000 });
}

// Walk the console's six steps for one exchange, with the deduction above the posted charge.
export async function runExchange(page: Page, opts: { deduction: boolean }) {
  // 01 Customer and shop charges
  await page.fill("#shop", "DEMO Jewellers");
  await page.fill("#pRef", "1000");
  await page.fill("#pTest", "500");
  await page.click("#start");
  // The customer link is shown on this first step, with the QR code.
  const customerHref = await page.locator('a[href*="c.html#tx="]').first().getAttribute("href", { timeout: 15_000 });
  await page.click("#next"); // 02 Scale witness

  // 02 Gross weight by hand
  await page.fill("#gross", "20.120");
  await page.click("#recGrossManual");
  await page.click("#next"); // 03 Document intelligence

  // 03 Document: nothing read from a document in this test
  await page.click("#docDone"); // moves on to 04 Gold analysis

  // 04 Stones, fineness with HUID and the hallmark photo
  await page.fill("#stones", "2");
  await page.click("#recStones");
  await page.selectOption("#fine", "916");
  await page.fill("#huid", "HM1234");
  await page.setInputFiles("#hallFile", PHOTO);
  await page.click("#recFine");
  await page.click("#next"); // 05 Valuation

  // 05 Deduction and rate
  if (opts.deduction) {
    await page.fill("#dRef", "1500"); // above the posted ₹1,000, so it is flagged
    await page.click("#recRef");
  }
  await page.fill("#rate", "12630");
  await page.fill("#rateDate", "2026-11-27");
  await page.click("#recRate");
  await page.click("#next"); // 06 Offer and receipt

  await page.click("#present");
  // The customer's link is the one the console shows for this exchange.
  expect(customerHref).toBeTruthy();
  return customerHref as string;
}

