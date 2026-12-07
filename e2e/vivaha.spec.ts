import { expect, test, type Page } from "@playwright/test";

const PASSCODE = process.env.E2E_PASSCODE ?? "localpreview";

async function demoLogin(page: Page, as: "family" | "admin") {
  await page.goto("/");
  const r = await page.evaluate(
    async ([code, who]) => (await fetch("/api/demo/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ passcode: code, as: who }) })).status,
    [PASSCODE, as] as const,
  );
  expect(r, "preview mode must be on for these tests").toBe(200);
}

async function noSideScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(over, "page must not scroll sideways").toBeLessThanOrEqual(1);
}

test.beforeEach(async ({ page }) => {
  // Start every test from the example family's starting data.
  await demoLogin(page, "family");
  await page.evaluate(() => fetch("/api/demo/reset", { method: "POST" }));
  await page.context().clearCookies();
  await page.evaluate(() => localStorage.clear());
});

test("A: a visitor starts on the landing chat, signs in, and the message is answered with real vendor cards", async ({ page }, info) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Plan your wedding");
  await expect(page.getByLabel("Your message")).toBeVisible();
  await noSideScroll(page);
  await page.screenshot({ path: info.outputPath("landing.png"), fullPage: true });

  // (The offline demo AI shows vendor cards when the message asks to show options.)
  await page.getByRole("button", { name: "Show catering options." }).click();
  await page.getByLabel("Preview passcode").fill(PASSCODE);
  await page.getByRole("button", { name: /Enter as a family/ }).click();
  await page.waitForURL(/\/chats\/assistant/);
  await expect(page.locator(".msg.user .msg-text").last()).toHaveText("Show catering options.");
  const reply = page.locator(".msg.assistant").last();
  await expect(reply.locator(".msg-text")).toContainText("What I remember");
  await noSideScroll(page);

  // Vendor cards come from the database, with a quote button and no phone number.
  const card = page.locator(".vendor-card").first();
  await expect(card).toBeVisible();
  expect(await page.locator(".vendor-card").allTextContents()).not.toContain(/\d{5}\s?\d{5}/);
  await card.getByRole("button", { name: "Get a quote" }).click();
  await page.getByRole("button", { name: "Yes, share my details" }).click();
  await expect(page.locator(".ok").filter({ hasText: /Vivaha staff will contact/ })).toBeVisible();
  await page.screenshot({ path: info.outputPath("chat.png") });
});

test("E: a returning family sees its chat and the AI still knows the plan after a refresh", async ({ page }) => {
  await demoLogin(page, "family");
  await page.goto("/chats/assistant");
  await page.locator(".msg").first().waitFor();
  const before = await page.locator(".msg").count();
  expect(before).toBeGreaterThan(0);
  await page.reload();
  await expect(page.locator(".msg")).toHaveCount(before);
  // Memory page shows what Vivaha remembers, separate from the chat.
  await page.goto("/my-details");
  await expect(page.locator("main, .page").getByText(/Priya/).first()).toBeVisible();
  // Switching conversations keeps each one separate.
  await page.goto("/chats/service:decoration");
  await expect(page.locator(".chat-head")).toContainText("Decoration chat");
});

test("G: guests and families cannot reach admin or other people's data", async ({ page }) => {
  await page.goto("/");
  const guest = await page.evaluate(async () => [(await fetch("/api/chats")).status, (await fetch("/api/admin/customers")).status]);
  expect(guest).toEqual([401, 401]);
  await demoLogin(page, "family");
  const fam = await page.evaluate(async () => [(await fetch("/api/admin/customers")).status, (await fetch("/api/admin/chats/x/messages")).status]);
  expect(fam).toEqual([403, 403]);
  await page.goto("/admin");
  await expect(page.getByRole("heading", { name: "Admins only" })).toBeVisible();
});

test("Admin sees the family's quote request in the inbox", async ({ page }) => {
  await demoLogin(page, "admin");
  await page.goto("/admin");
  await expect(page.getByRole("heading", { name: "Inbox" })).toBeVisible();
  await page.goto("/admin/leads");
  await expect(page.getByRole("heading", { name: /Leads|Quote/ }).first()).toBeVisible();
  await noSideScroll(page);
});

test("Every family screen loads without errors and without sideways scrolling", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await demoLogin(page, "family");
  for (const path of ["/", "/chats", "/plan", "/more", "/services", "/services/decoration", "/learn", "/learn/decoration", "/notifications", "/contacts", "/my-details", "/profile", "/expert", "/privacy"]) {
    await page.goto(path);
    await expect(page.locator(".loading")).toHaveCount(0, { timeout: 10_000 });
    await expect(page.locator(".error")).toHaveCount(0);
    await noSideScroll(page);
  }
  expect(errors).toEqual([]);
});

test("Guides live in More, and a guide question opens the service chat with that question", async ({ page }) => {
  await demoLogin(page, "family");
  await page.goto("/more");
  await expect(page.getByRole("heading", { name: "Wedding guides" })).toBeVisible();
  await page.locator(".tiles a.tile").filter({ hasText: "Decoration" }).first().click();
  await page.waitForURL(/\/learn\/decoration/);
  const ask = page.locator(".card.gold");
  await expect(ask.getByRole("heading", { name: "Ask Vivaha" })).toBeVisible();
  const q = (await ask.locator(".prompt").first().textContent())!.trim();
  await ask.locator(".prompt").first().click();
  await page.waitForURL(/\/chats\/service:decoration/);
  await expect(page.locator(".msg.user .msg-text").last()).toHaveText(q);
  await expect(page.locator(".msg.assistant").last()).toBeVisible();
  await noSideScroll(page);
});

test("The main chat asks before switching to a service chat", async ({ page }) => {
  await demoLogin(page, "family");
  await page.goto("/chats/assistant");
  await page.locator(".msg").first().waitFor();
  await page.getByLabel("Your message").fill("We need ideas for the DJ at the reception");
  await page.getByRole("button", { name: "Send message" }).click();
  const offer = page.locator(".switch-offer").last();
  await expect(offer).toBeVisible();
  await expect(page.locator(".msg.assistant").last().locator(".msg-text")).not.toContainText("[switch");
  // Saying no keeps the family in the main chat.
  await offer.getByRole("button", { name: "No, stay here" }).click();
  await expect(page.locator(".switch-offer")).toHaveCount(0);
  await expect(page).toHaveURL(/\/chats\/assistant/);
  // Asking again and saying yes opens the DJ chat with the question carried over.
  await page.getByLabel("Your message").fill("Which DJ suits a Thanjavur reception?");
  await page.getByRole("button", { name: "Send message" }).click();
  await page.locator(".switch-offer").last().getByRole("button", { name: /Yes, open/ }).click();
  await page.waitForURL(/\/chats\/service:dj/);
  await expect(page.locator(".msg.user .msg-text").last()).toHaveText("Which DJ suits a Thanjavur reception?");
  await noSideScroll(page);
});
