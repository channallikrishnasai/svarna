import { expect, test } from "@playwright/test";
import { PHOTO, runExchange, signIn } from "./helpers";

// P0 flow on svarna's own pages: the counter enters an exchange, a deduction above the posted charge is flagged,
// the customer reviews it on her phone, accepts the offer, gives consent, gets the receipt, and verifies it.
// All names, weights and rates are DEMO data.
test("P0 flow: counter → flagged deduction → customer review → consent → receipt → verify", async ({ browser, request }) => {
  const staffCtx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const staff = await staffCtx.newPage();
  await signIn(staff, request);
  const customerLink = await runExchange(staff, { deduction: true });

  // Customer on a phone-sized screen, in the same browser profile so the receipt can be read from her copy.
  const customerCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, baseURL: "http://127.0.0.1:3900" });
  const customer = await customerCtx.newPage();
  await customer.goto(customerLink);
  // The token is read from the link and wiped from the address bar and history at once.
  await expect.poll(() => customer.url()).not.toContain("&t=");

  // The live mirror shows the exchange lines with where each came from.
  await expect(customer.getByText("Gross weight").first()).toBeVisible({ timeout: 20_000 });
  await expect(customer.getByText("entered by hand").first()).toBeVisible();

  // The deduction above the posted charge is flagged; she can ask for a review.
  await expect(customer.locator("#flagModal")).toBeVisible({ timeout: 20_000 });
  await customer.click("#fYes");
  await expect(customer.locator("#flagModal")).toBeHidden();
  // Asking for a review opens the evidence replay; she steps through it and closes it.
  await expect(customer.locator("#drsModal")).toBeVisible({ timeout: 10_000 });
  for (let i = 0; i < 6 && (await customer.locator("#drsModal").isVisible()); i++) await customer.click("#dNext");
  await expect(customer.locator("#drsModal")).toBeHidden();

  // The offer waits for the review: the counter answers it, and she accepts that explanation first.
  await staff.goto("http://127.0.0.1:3900/console.html#drs");
  await staff.fill("#explain", "The testing charge is the posted amount plus the re-test fee on the lab receipt.");
  await staff.click("#saveExplain");
  await expect(customer.locator("#drsAccept")).toBeVisible({ timeout: 20_000 });
  await customer.click("#drsAccept");

  // She accepts the offer shown on her phone.
  await expect(customer.locator("#acc")).toBeVisible({ timeout: 20_000 });
  await customer.click("#acc");

  // Consent is a separate step with its own wording; she agrees.
  await expect(customer.locator("#cYes")).toBeVisible({ timeout: 20_000 });
  await customer.click("#cYes");

  // The receipt is signed and she can open it to verify.
  const open = customer.getByRole("link", { name: /Open receipt/ });
  await expect(open).toBeVisible({ timeout: 20_000 });
  await open.click();
  await expect(customer.getByText("Verified on this device.")).toBeVisible({ timeout: 20_000 });
  await expect(customer.getByText(/Valid · the record has not changed/)).toBeVisible();
  await expect(customer.getByText("Receipt integrity")).toBeVisible();
  await expect(customer.getByText("Digital signature")).toBeVisible();

  // The Passport keeps the same receipt, with each figure labelled by its source and what is verified.
  await customer.goto("/passport.html");
  await expect(customer.getByText("Purity", { exact: true })).toBeVisible({ timeout: 10_000 });
  await expect(customer.getByText("HUID not independently verified").first()).toBeVisible();

  // The QR on the Passport page opens the full receipt, with its photos, on another phone that has no Passport.
  const qr = customer.locator(".pp-visa .pp-qr").first();
  await expect(qr).toHaveAttribute("src", /receipt\.html/, { timeout: 10_000 });
  const link = decodeURIComponent(new URL((await qr.getAttribute("src"))!, "http://127.0.0.1:3900").searchParams.get("d")!);
  const otherCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const other = await otherCtx.newPage();
  await other.goto(link.replace(/^http:\/\/[^/]+/, "http://127.0.0.1:3900"));
  await expect(other.getByText("Verified on this device.")).toBeVisible({ timeout: 20_000 });
  await expect(other.getByText("Gold value")).toBeVisible();
  await expect(other.locator("#ph img").first()).toBeVisible({ timeout: 10_000 });
  await expect(other.getByText("Matches the signed record").first()).toBeVisible();
  // The share token leaves the address bar; a reload in the same tab still opens the receipt.
  expect(other.url()).not.toContain("s=");
  await other.reload();
  await expect(other.getByText("Verified on this device.")).toBeVisible({ timeout: 20_000 });
  await otherCtx.close();

  await staffCtx.close();
  await customerCtx.close();
});

test("the sample photo used by the flow is present", async () => {
  const fs = await import("node:fs");
  expect(fs.existsSync(PHOTO)).toBe(true);
});
