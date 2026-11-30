import { expect, test } from "@playwright/test";
import { runExchange, signIn } from "./helpers";

// Declined consent: no receipt is stored, and the customer can still see the offer and its evidence. DEMO data.
test("declined consent: no receipt, and the offer and its evidence stay visible", async ({ browser, request }) => {
  const staffCtx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const staff = await staffCtx.newPage();
  await signIn(staff, request);
  const customerLink = await runExchange(staff, { deduction: false });

  const customerCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, baseURL: "http://127.0.0.1:3900" });
  const customer = await customerCtx.newPage();
  await customer.goto(customerLink);

  await expect(customer.locator("#acc")).toBeVisible({ timeout: 20_000 });
  await customer.click("#acc");
  await expect(customer.locator("#cNo")).toBeVisible({ timeout: 20_000 });
  await customer.click("#cNo");

  await expect(customer.getByText("No receipt stored")).toBeVisible({ timeout: 20_000 });
  // The offer she accepted and the lines behind it remain on her screen.
  await expect(customer.getByText("Gross weight").first()).toBeVisible();
  await expect(customer.getByText("entered by hand").first()).toBeVisible();
  await expect(customer.getByRole("link", { name: /Open receipt/ })).toHaveCount(0);

  await staffCtx.close();
  await customerCtx.close();
});
