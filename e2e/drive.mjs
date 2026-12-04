// End-to-end drive of the BUILT app in a real browser (Chromium via
// Playwright) against `npm run serve` (Worker + local D1, demo sign-in on).
// Usage: npm run build && npm run serve (other terminal), then npm run e2e.
// Exits non-zero on any failed check. Screenshots land in e2e/shots/:
// look at them before landing UI work.

import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import jsQR from "jsqr";

// require() so a globally installed Playwright (as in cloud sessions) resolves too.
const { chromium } = createRequire(import.meta.url)("playwright");

const BASE = process.argv[2] ?? "http://localhost:8787";
const SHOTS = "e2e/shots";
mkdirSync(SHOTS, { recursive: true });

let failures = 0;
const check = (ok, label, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}${!ok && detail ? `\n        ${detail}` : ""}`);
  if (!ok) failures++;
};

const browser = await chromium.launch();
const problems = [];
// Console errors a step deliberately causes; set around that step only.
let expected = [];

async function session(name, options = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: "en-AU", ...options });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => problems.push(`${name}: ${e.message}`));
  page.on("dialog", (d) => {
    problems.push(`${name}: unexpected dialog "${d.message()}" (script ran?)`);
    void d.dismiss();
  });
  page.on("console", (m) => {
    const t = m.text();
    if (/Content.Security.Policy|Refused to/i.test(t)) problems.push(`${name} CSP: ${t}`);
    else if (m.type() === "error" && !/status of 401/.test(t) && !expected.some((re) => re.test(t))) problems.push(`${name} console: ${t}`);
  });
  return { ctx, page };
}

/** Decode the on-screen QR code with jsQR: proves what the user sees actually scans. */
async function scanPreview(page) {
  const px = await page.evaluate(async () => {
    const svg = document.querySelector("svg.qr-frame");
    const xml = new XMLSerializer().serializeToString(svg);
    const img = new Image();
    img.src = `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(xml)))}`;
    await img.decode();
    const c = document.createElement("canvas");
    c.width = c.height = 600;
    const ctx = c.getContext("2d");
    ctx.drawImage(img, 0, 0, 600, 600);
    return Array.from(ctx.getImageData(0, 0, 600, 600).data);
  });
  return jsQR(Uint8ClampedArray.from(px), 600, 600)?.data ?? null;
}

const input = (page) => page.getByRole("textbox", { name: "Web address", exact: true });

// ------------------------------------------------------------ anonymous generator
{
  const { ctx, page } = await session("anon");
  await page.goto(BASE);
  await page.getByRole("heading", { level: 1, name: "A QR code for any web page" }).waitFor();
  await page.screenshot({ path: `${SHOTS}/01-home.png` });
  check(await page.getByRole("button", { name: "Try a demo account" }).isVisible(), "demo sign-in offered (local/dev)");

  await input(page).fill("example.com/hello");
  const qr = page.getByRole("img", { name: "QR code for https://example.com/hello", exact: true });
  await qr.waitFor();
  check(await page.getByText("https://example.com/hello", { exact: true }).isVisible(), "shows the exact address the code opens");
  check((await scanPreview(page)) === "https://example.com/hello", "the on-screen code scans back to the address");
  await page.screenshot({ path: `${SHOTS}/02-generated.png` });

  // Centre logo still scans.
  await page.getByRole("button", { name: "Style and size" }).click();
  await page.getByRole("switch", { name: /bulb in the centre/ }).check();
  await page.waitForTimeout(300);
  check((await scanPreview(page)) === "https://example.com/hello", "with the centre logo, the code still scans");
  await page.screenshot({ path: `${SHOTS}/03-logo.png` });

  // Download produces a PNG.
  const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download PNG" }).click()]);
  check(dl.suggestedFilename() === "qr-example-com.png", "PNG download has a safe file name", dl.suggestedFilename());

  // Dangerous schemes never become a code.
  await input(page).fill("javascript:alert(document.cookie)");
  await page.getByText("Only http and https addresses").waitFor();
  check((await page.locator("svg.qr-frame").count()) === 0, "a javascript: address is refused, no code drawn");
  await input(page).fill("https://bank.example@evil.example/");
  check(await page.getByText("user name or password").isVisible(), "the user@host disguise is refused");
  await ctx.close();
}

// ------------------------------------------------------------ share target
{
  const { ctx, page } = await session("share");
  await page.goto(`${BASE}/?title=Hi&text=${encodeURIComponent("Have a look https://example.org/shared?x=1")}`);
  await page.getByRole("img", { name: "QR code for https://example.org/shared?x=1", exact: true }).waitFor();
  check((await input(page).inputValue()) === "https://example.org/shared?x=1", "a page shared into the app becomes its code");
  check(!page.url().includes("?"), "share parameters are tidied out of the address bar");
  await ctx.close();
}

// ------------------------------------------------------------ signed in (throwaway demo account)
{
  const { ctx, page } = await session("user");
  await page.goto(BASE);
  await page.getByRole("button", { name: "Try a demo account" }).click();
  await page.getByRole("heading", { level: 1, name: "Hi, Demo visitor" }).waitFor();
  check(await page.getByText("throwaway demo account").isVisible(), "demo accounts are labelled as throwaway");

  // Stored XSS attempt through the label: must show as text, never run.
  const evil = `<img src=x onerror="window.__xss=1;alert(1)">`;
  await input(page).fill("https://example.com/first");
  await page.getByRole("textbox", { name: "Label", exact: true }).fill(evil);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await page.getByText("Saved to your codes.").waitFor();
  await page.getByText(evil, { exact: true }).waitFor();
  check((await page.evaluate(() => window.__xss)) === undefined, "markup in a saved label shows as text and never runs");

  await input(page).fill("https://example.com/second");
  await page.getByRole("textbox", { name: "Label", exact: true }).fill("My site");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await page.getByText("My site", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Make My site my default", exact: true }).click();
  await page.getByText("Default", { exact: true }).waitFor();
  await page.screenshot({ path: `${SHOTS}/04-saved.png`, fullPage: true });

  await page.reload();
  await page.getByRole("heading", { level: 1, name: "Hi, Demo visitor" }).waitFor();
  await page.getByRole("img", { name: "QR code for https://example.com/second", exact: true }).waitFor();
  check((await input(page).inputValue()) === "https://example.com/second", "the default code opens with the app");

  // Edit, then refuse a bad edit.
  await page.getByRole("button", { name: "Edit My site", exact: true }).click();
  expected = [/status of 400/];
  const dialog = page.getByRole("dialog", { name: "Edit code" });
  await dialog.getByRole("textbox", { name: "Web address" }).fill("javascript:alert(1)");
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await dialog.getByText("Only http and https").waitFor();
  check(true, "the server refuses a javascript: edit with a readable message");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  expected = [];

  // Profile: display name + default style.
  await page.getByRole("button", { name: "Account menu" }).click();
  await page.getByRole("menuitem", { name: "Profile and data" }).click();
  const prof = page.getByRole("dialog", { name: "Your profile" });
  await prof.getByRole("textbox", { name: "Display name" }).fill("Tester");
  await prof.getByRole("button", { name: "Save profile" }).click();
  await prof.getByText("Profile saved.").waitFor();
  await page.screenshot({ path: `${SHOTS}/05-profile.png` });
  const [exp] = await Promise.all([page.waitForEvent("download"), prof.getByRole("link", { name: "Download my data" }).click()]);
  check(exp.suggestedFilename() === "qr-my-data.json", "data export downloads");
  await page.keyboard.press("Escape");
  await page.getByRole("heading", { level: 1, name: "Hi, Tester" }).waitFor();
  check(true, "display name shows in the greeting");

  // Delete one code.
  await page.getByRole("button", { name: `Delete ${evil}`, exact: true }).click();
  await page.getByRole("dialog", { name: "Delete this code?" }).getByRole("button", { name: "Delete" }).click();
  await page.getByText(evil, { exact: true }).waitFor({ state: "detached" });
  check(true, "a code can be deleted");

  // Offline: the service worker serves the shell and codes are still made on-device.
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.evaluate(() => navigator.serviceWorker.ready);
  check(await page.evaluate(() => !!navigator.serviceWorker.controller), "service worker is in control of the page");
  expected = [/ERR_INTERNET_DISCONNECTED/];
  await ctx.setOffline(true);
  await page.reload();
  await input(page).fill("https://example.net/offline");
  await page.getByRole("img", { name: "QR code for https://example.net/offline", exact: true }).waitFor();
  check((await scanPreview(page)) === "https://example.net/offline", "offline: the app loads and still makes scannable codes");
  await page.screenshot({ path: `${SHOTS}/06-offline.png` });
  const cached = await page.evaluate(async () => {
    const out = [];
    for (const name of await caches.keys()) for (const req of await (await caches.open(name)).keys()) out.push(new URL(req.url).pathname);
    return out;
  });
  check(cached.length > 0 && !cached.some((p) => p.startsWith("/api/")), "no API response (personal data) is in the offline cache", cached.filter((p) => p.startsWith("/api")).join(","));
  await ctx.setOffline(false);
  expected = [];

  // Delete the account.
  await page.reload();
  await page.getByRole("button", { name: "Account menu" }).click();
  await page.getByRole("menuitem", { name: "Profile and data" }).click();
  await prof.getByRole("textbox", { name: "Type DELETE to confirm" }).fill("DELETE");
  await prof.getByRole("button", { name: "Delete my account" }).click();
  await page.getByRole("heading", { level: 1, name: "A QR code for any web page" }).waitFor();
  check(true, "account deletion signs out and returns to the start");
  await ctx.close();
}

// ------------------------------------------------------------ phone layout, privacy page
{
  const { ctx, page } = await session("phone", { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await page.goto(BASE);
  await input(page).fill("example.com");
  await page.getByRole("img", { name: "QR code for https://example.com/", exact: true }).waitFor();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  check(!overflow, "no sideways scroll on a phone");
  await page.screenshot({ path: `${SHOTS}/07-phone.png`, fullPage: true });
  await page.goto(`${BASE}/privacy`);
  await page.getByRole("heading", { level: 1, name: "Privacy" }).waitFor();
  await page.screenshot({ path: `${SHOTS}/08-privacy.png`, fullPage: true });
  check(true, "privacy page renders");
  await ctx.close();
}

// ------------------------------------------------------------ dark mode
{
  const { ctx, page } = await session("dark", { colorScheme: "dark" });
  await page.goto(BASE);
  await input(page).fill("example.com/dark");
  await page.getByRole("img", { name: "QR code for https://example.com/dark", exact: true }).waitFor();
  check((await scanPreview(page)) === "https://example.com/dark", "dark mode: the code keeps its own light background and scans");
  await page.screenshot({ path: `${SHOTS}/09-dark.png` });
  await ctx.close();
}

await browser.close();
check(problems.length === 0, "no page errors, CSP violations, dialogs or console errors", problems.join("\n        "));
console.log(failures ? `\n${failures} check(s) failed` : "\nAll checks passed");
process.exit(failures ? 1 : 0);
