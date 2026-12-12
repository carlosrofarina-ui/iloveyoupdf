import { test, expect, type Page } from "@playwright/test";
import path from "path";

/**
 * E-mail flows against a fake inbox (Mailpit). Needs the site running with Postgres and
 * SMTP_HOST/SMTP_PORT pointing at Mailpit's SMTP; MAILPIT_URL is Mailpit's API.
 * Test stack: docker compose -p ilyp-test -f web/e2e/integrations.compose.yml up -d
 */
const MAILPIT = process.env.MAILPIT_URL ?? "http://127.0.0.1:58025";
const FX = path.resolve(__dirname, "../../tests/fixtures");
const PASSWORD = "senha-forte-123";
const newEmail = (tag: string) => `${tag}-${Date.now()}-${Math.round(Math.random() * 1e6)}@example.com`;

interface MailMsg { ID: string; Subject: string; Text: string; HTML: string; Attachments: { FileName: string; ContentType: string }[] }

/** Waits for the newest message to `to` whose subject matches. */
async function inbox(to: string, subject: RegExp, timeout = 15_000): Promise<MailMsg> {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const r = await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:"${to}"`)}`);
    const list = ((await r.json()) as { messages: { ID: string; Subject: string }[] }).messages ?? [];
    const hit = list.find((m) => subject.test(m.Subject));
    if (hit) return (await (await fetch(`${MAILPIT}/api/v1/message/${hit.ID}`)).json()) as MailMsg;
    await new Promise((res) => setTimeout(res, 300));
  }
  throw new Error(`no e-mail to ${to} matching ${subject}`);
}
const linkIn = (m: MailMsg, re: RegExp) => {
  const u = m.Text.match(re)?.[0];
  if (!u) throw new Error("no link in e-mail:\n" + m.Text);
  return new URL(u);
};
/** E-mail links use AUTH_URL; open them on the site under test. */
const local = (u: URL) => u.pathname + u.search;

async function register(page: Page, email: string) {
  await page.goto("/en/register");
  await page.locator('input[name="name"]').fill("Ana Teste");
  await page.locator('input[name="email"]').fill(email);
  await page.locator('input[name="password"]').fill(PASSWORD);
  await page.getByRole("button", { name: "Create account", exact: true }).click();
  await expect(page).toHaveURL(/\/en\/files$/);
}

test("sign up → confirm e-mail → forgot password → new password works", async ({ page }) => {
  const email = newEmail("forgot");
  await register(page, email);

  // unverified accounts work, with a reminder
  await expect(page.getByTestId("verify-banner")).toContainText(email);
  const verify = await inbox(email, /^Confirm your e-mail/);
  expect(verify.HTML).toContain("#FF2D46");
  await page.goto(local(linkIn(verify, /https?:\/\/\S+\/en\/verify-email\?token=[\w-]+/)));
  await expect(page.getByRole("status")).toContainText("E-mail confirmed");
  await page.goto("/en/files");
  await expect(page.getByTestId("verify-banner")).toHaveCount(0);

  // sign out, then "Forgot your password?"
  await page.getByTestId("account-menu").click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await page.goto("/en/login");
  await page.getByTestId("forgot-link").click();
  await expect(page).toHaveURL(/\/en\/forgot-password$/);
  await page.locator('input[name="email"]').fill(email);
  await page.getByRole("button", { name: "Send link" }).click();
  await expect(page.getByRole("status")).toContainText("If there is an account");

  const reset = await inbox(email, /^Reset your iloveyoupdf password/);
  const link = local(linkIn(reset, /https?:\/\/\S+\/en\/reset-password\?token=[\w-]+/));
  await page.goto(link);
  await page.locator('input[name="password"]').fill("nova-senha-456");
  await page.getByRole("button", { name: "Save new password" }).click();
  await expect(page.getByRole("status")).toContainText("Password changed");

  // single use
  await page.goto(link);
  await page.locator('input[name="password"]').fill("outra-senha-789");
  await page.getByRole("button", { name: "Save new password" }).click();
  await expect(page.getByText("This link is invalid, has expired or was already used")).toBeVisible();

  // old password fails, new one works
  await page.goto("/en/login");
  await page.locator('input[name="email"]').fill(email);
  await page.locator('input[name="password"]').fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByText(/^Wrong e-mail or password/)).toBeVisible();
  await page.locator('input[name="password"]').fill("nova-senha-456");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/en\/files$/);
});

test("forgot password for an unknown e-mail answers the same and sends nothing", async ({ page }) => {
  const email = newEmail("ghost");
  await page.goto("/en/forgot-password");
  await page.locator('input[name="email"]').fill(email);
  await page.getByRole("button", { name: "Send link" }).click();
  await expect(page.getByRole("status")).toContainText("If there is an account");
  await expect(inbox(email, /.*/, 2500)).rejects.toThrow();
});

test("signature request by e-mail: signer gets the link, owner gets the signed PDF", async ({ page, browser }) => {
  const owner = newEmail("owner");
  const signerEmail = newEmail("signer");
  await register(page, owner);
  await page.goto("/en/sign-requests");
  await page.getByTestId("sign-file").setInputFiles(path.join(FX, "pt-sample.pdf"));
  const sheet = page.getByTestId("field-page");
  await expect(sheet).toBeVisible();
  const box = (await sheet.boundingBox())!;
  await sheet.click({ position: { x: box.width * 0.5, y: box.height * 0.75 } });
  await page.getByLabel("Signer's e-mail (optional)").fill(signerEmail);
  await page.getByRole("button", { name: "Create link" }).click();
  await expect(page.getByTestId("sign-emailed")).toHaveText(`We sent the link to ${signerEmail}.`);

  const req = await inbox(signerEmail, /asked you to sign "pt-sample\.pdf"/);
  expect(req.Subject).toBe('Ana Teste asked you to sign "pt-sample.pdf"');
  const link = local(linkIn(req, /https?:\/\/\S+\/en\/s\/[\w-]{20,}/));

  const ctx = await browser.newContext();
  const signer = await ctx.newPage();
  await signer.goto(link);
  await signer.getByLabel("Your full name").fill("Maria Assinante");
  const pad = signer.locator("canvas[aria-describedby='sig-d']");
  const pb = (await pad.boundingBox())!;
  await signer.mouse.move(pb.x + 30, pb.y + pb.height / 2);
  await signer.mouse.down();
  for (let i = 1; i <= 12; i++) await signer.mouse.move(pb.x + 30 + i * 25, pb.y + pb.height / 2 + (i % 2 ? -20 : 20));
  await signer.mouse.up();
  await signer.getByRole("button", { name: "Sign document" }).click();
  await expect(signer.getByTestId("signer-status")).toContainText("Done");
  await ctx.close();

  const done = await inbox(owner, /"pt-sample\.pdf" was signed/);
  expect(done.Text).toContain("Maria Assinante");
  expect(done.Attachments).toEqual([expect.objectContaining({ FileName: "pt-sample-signed.pdf", ContentType: "application/pdf" })]);
});
