import { expect, test } from "@playwright/test";
import { signIn } from "./helpers";

// The karigar return form assumes nothing: the issue and "part or last" must be chosen, the outcome is shown
// before it is recorded, and settling with a loss asks first, naming the weight.
test("karigar return: no defaults, preview, confirm before a loss is recorded", async ({ page, request }) => {
  const name = "Karigar " + Date.now().toString(36);
  await signIn(page, request);
  await page.goto("/console.html#register");
  for (const g of ["10", "20"]) {
    await page.fill("#kn", name); await page.fill("#kg", g); await page.click("#issue");
    await expect(page.locator("#rk option", { hasText: `${name} · ${g}.000 g` })).toHaveCount(1);
  }
  // Nothing is chosen at the start.
  await expect(page.locator("#rk")).toHaveValue("");
  await expect(page.locator('input[name="rkind"]:checked')).toHaveCount(0);
  await page.click("#ret");
  await expect(page.getByText("Choose which issue this return is for.")).toBeVisible();

  const second = page.locator("#rk option", { hasText: `${name} · 20.000 g` });
  await page.selectOption("#rk", (await second.getAttribute("value"))!);
  await page.fill("#rg", "15");
  await page.click("#ret");
  await expect(page.getByText("Say whether this is part of the work or the last of it.")).toBeVisible();

  // Part of the work: no loss, the rest stays out.
  await page.check('input[name="rkind"][value="part"]');
  await expect(page.locator("#rprev")).toContainText("5.000 g will still be out");
  await page.click("#ret");
  await expect(page.locator("#rk option", { hasText: `${name} · 20.000 g issued` })).toContainText("5.000 g out");

  // The last of it, 4.8 g back: the preview names the loss, and the shop must confirm it.
  await page.selectOption("#rk", (await page.locator("#rk option", { hasText: `${name} · 20.000 g` }).getAttribute("value"))!);
  await page.fill("#rg", "4.8");
  await page.check('input[name="rkind"][value="last"]');
  await expect(page.locator("#rprev")).toContainText("Settling records 0.200 g as loss (1% of 20.000 g)");
  let asked = "";
  page.once("dialog", (d) => { asked = d.message(); d.dismiss(); });
  await page.click("#ret");
  await expect.poll(() => asked).toContain("0.200 g (1%) counted as loss");
  await expect(page.locator("#rk option", { hasText: `${name} · 20.000 g` })).toHaveCount(1); // dismissed: nothing recorded
  page.once("dialog", (d) => d.accept());
  await page.click("#ret");
  await expect(page.locator("#rk option", { hasText: `${name} · 20.000 g` })).toHaveCount(0);
  await expect(page.locator("tr", { hasText: name })).toContainText("0.200 g (1%)");
  await expect(page.locator("tr", { hasText: name })).toContainText("10.000 g"); // the first issue is still out, not lost
});

test("register page: the same return form, nothing pre-chosen", async ({ page, request }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await signIn(page, request);
  await page.goto("/register.html");
  await expect(page.locator('input[name="kKind"]')).toHaveCount(2);
  await expect(page.locator('input[name="kKind"]:checked')).toHaveCount(0);
  await expect(page.locator("#kIssue")).toHaveValue("");
  await page.click("#ret");
  await expect(page.locator("#karMsg")).toContainText(/Choose which issue|Nothing is out/);
  expect(errors).toEqual([]);
});
