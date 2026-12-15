import { expect, test } from "@playwright/test";
import { PHOTO, signIn } from "./helpers";

// A shop that prices on its 22K rate, posts a melting percentage, and pays less for cash. DEMO data.
test("22K rate, melting percentage and cash: entered at the counter, explained on the phone", async ({ browser, request }) => {
  const staff = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  await signIn(staff, request);
  await staff.fill("#shop", "DEMO Jewellers");
  await staff.fill("#pMelt", "2");
  await staff.fill("#pCash", "200");
  await staff.click("#start");
  await expect(staff.locator("#frozen")).toContainText("melting 2% of the gold value, ₹200 less per gram if paid in cash");
  const link = await staff.locator('a[href*="c.html#tx="]').first().getAttribute("href");
  await staff.click("#next");
  await staff.fill("#gross", "20.120");
  await staff.click("#recGrossManual");
  await staff.click("#next");
  await staff.click("#docDone");
  await staff.fill("#stones", "2");
  await staff.click("#recStones");
  await staff.selectOption("#fine", "916");
  await staff.fill("#huid", "HM1234");
  await staff.setInputFiles("#hallFile", PHOTO);
  await staff.click("#recFine");
  await staff.click("#next");

  // A shop rate is not recorded until the counter says which gold it is for.
  await staff.fill("#shopRate", "11570");
  await staff.click("#recShopRate");
  await expect(staff.getByText("Choose whether the rate is for 22K or 24K gold.")).toBeVisible();
  await staff.selectOption("#shopBasis", "916");
  await staff.click("#recShopRate");
  await expect(staff.locator("#valuation")).toContainText("shop 22K rate");
  await expect(staff.locator("#valuation")).toContainText("₹2,09,648.4");
  await expect(staff.locator("#valuation")).toContainText("Choose cash or exchange");
  await staff.click('#settle [data-mode="cash"]');
  await expect(staff.locator('#settle [data-mode="cash"]')).toHaveAttribute("aria-pressed", "true");
  await expect(staff.locator("#valuation")).toContainText("Cash payment");

  const phone = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  await phone.goto(link!);
  await expect(phone.locator("#frozen")).toContainText("melting 2% of the gold value");
  await phone.click('.langs [data-l="en"]');
  await expect(phone.locator('li[data-key="rate"]')).toContainText("22 karat gold is 11570 rupees per gram");
  await expect(phone.locator('li[data-key="ded:cash"]')).toContainText("₹200 less per gram of net weight");

  // Above the posted percentage: flagged on the phone with both percentages, then corrected.
  await staff.fill("#dMelt", "2.5");
  await staff.click("#recMelt");
  await expect(phone.locator("#fBody")).toContainText("(2.5% of the gold value)");
  await expect(phone.locator("#fBody")).toContainText("(2% of the gold value)");
  await phone.click("#fNo");
  await staff.fill("#dMelt", "2");
  await staff.click("#recMelt");
  await staff.click("#next");
  await staff.click("#present");
  await expect(phone.locator("#offer")).toContainText("₹2,00,331.43"); // 2,09,648.40 − 1,500 − 4,192.97 − 3,624
  await expect(phone.locator("#offer")).toContainText("Cash payment");
  await expect(phone.locator("#offer")).toContainText("All deductions are within posted charges.");
  expect(await phone.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "no sideways scroll").toBe(true);
  await phone.screenshot({ path: "test-results/pricing-phone.png", fullPage: true });
  await phone.click("#acc");
  await phone.click("#cYes");
  await phone.getByRole("link", { name: /Open receipt/ }).click();
  await expect(phone.getByText("Verified on this device.")).toBeVisible({ timeout: 20_000 });
  await expect(phone.locator("#rc")).toContainText("Paid by: Cash payment");
});
