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
  check(await page.getByRole("switch", { name: /bulb in the centre/ }).isChecked(), "the Amhazing bulb is on by default");
  await page.getByRole("switch", { name: /bulb in the centre/ }).check();
  await page.waitForTimeout(300);
  check((await scanPreview(page)) === "https://example.com/hello", "with the centre logo, the code still scans");
  await page.screenshot({ path: `${SHOTS}/03-logo.png` });

  // Download produces a PNG.
  const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download PNG" }).click()]);
  check(dl.suggestedFilename() === "qr-example-com.png", "PNG download has a safe file name", dl.suggestedFilename());

  // Your own logo: stays on this device, replaces the bulb, still scans.
  {
    const jpeg = await page.evaluate(() => {
      const c = document.createElement("canvas");
      c.width = 600;
      c.height = 300;
      const g = c.getContext("2d");
      g.fillStyle = "#d22";
      g.fillRect(0, 0, 600, 300);
      g.fillStyle = "#13c";
      g.beginPath();
      g.arc(300, 150, 120, 0, Math.PI * 2);
      g.fill();
      return c.toDataURL("image/jpeg", 0.9).split(",")[1];
    });
    const sent = [];
    const watch = (r) => r.method() !== "GET" && sent.push(`${r.method()} ${r.url()}`);
    page.on("request", watch);
    const fileInput = page.locator('input[type="file"]').first();
    await fileInput.setInputFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("not an image") });
    await page.getByText("Use a PNG, JPEG or WebP image.").waitFor();
    check(true, "a file that isn't an image is refused");
    await fileInput.setInputFiles({ name: "my-logo.jpg", mimeType: "image/jpeg", buffer: Buffer.from(jpeg, "base64") });
    await page.getByText("Your logo is in the centre. It stays on this device.").waitFor();
    await page.waitForTimeout(300);
    const href = await page.locator("svg.qr-frame image").getAttribute("href");
    check(/^data:image\/png;base64,/.test(href ?? "") && (await page.getByRole("switch", { name: /Your logo in the centre/ }).isChecked()), "your logo replaces the bulb in the preview");
    check((await scanPreview(page)) === "https://example.com/hello", "with your own logo, the code still scans");
    const stored = await page.evaluate(() => localStorage.getItem("qr.logo.v1") ?? "");
    const dims = Buffer.from(stored.split(",")[1] ?? "", "base64");
    check(dims.length > 24 && dims.readUInt32BE(16) === 256 && dims.readUInt32BE(20) === 256, "the logo is kept on the device as a 256 px PNG (re-encoded, so no EXIF)");
    await page.screenshot({ path: `${SHOTS}/03b-own-logo.png` });
    const [own] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "SVG", exact: true }).click()]);
    const svgText = (await import("node:fs")).readFileSync(await own.path(), "utf8");
    check(svgText.includes("data:image/png;base64,") && !svgText.includes("image/svg+xml;base64"), "the SVG download carries your logo, not the bulb");
    await page.reload();
    await page.getByRole("button", { name: "Style and size" }).click();
    await page.getByRole("switch", { name: /Your logo in the centre/ }).waitFor();
    check(true, "your logo is still there after a reload");
    page.off("request", watch);
    check(sent.length === 0, "the logo never left the browser (no uploads while choosing or using it)", sent.join("; "));
    await page.getByRole("button", { name: "Use the bulb" }).click();
    await page.getByRole("switch", { name: /bulb in the centre/ }).waitFor();
    check((await page.evaluate(() => localStorage.getItem("qr.logo.v1"))) === null, "Use the bulb removes your logo from the device");
    if ((await input(page).inputValue()) === "") await input(page).fill("example.com/hello");
  }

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
  const { ctx, page } = await session("user", { permissions: ["clipboard-read", "clipboard-write"] });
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

  // PNG size is part of the saved default style.
  await page.getByRole("button", { name: "Style and size" }).click();
  // Mantine's Select yields two labelled elements; the first is the visible input.
  const sizeBox = page.getByLabel("PNG size (pixels)", { exact: true }).first();
  await page.waitForTimeout(400); // let the accordion finish opening
  await sizeBox.focus();
  await page.keyboard.press("ArrowDown"); // opens the list on the current size
  await page.getByRole("option", { name: "2048", exact: true }).waitFor();
  for (let i = 0; i < 3 && (await page.getByRole("option", { name: "2048", exact: true }).getAttribute("data-combobox-selected")) === null; i++) await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  check((await sizeBox.inputValue()) === "2048", "PNG size can be picked with the keyboard", await sizeBox.inputValue());
  await page.getByRole("button", { name: "Account menu" }).click();
  await page.getByRole("menuitem", { name: "Profile and data" }).click();
  await prof.getByRole("button", { name: "Use current style as default" }).click();
  await prof.getByText("PNG size are now your default").waitFor();
  await page.keyboard.press("Escape");
  await page.reload();
  await page.getByRole("heading", { level: 1, name: "Hi, Tester" }).waitFor();
  await page.getByRole("button", { name: "Style and size" }).click();
  // The profile loads after the page does: wait for it rather than race it.
  await page.waitForFunction(() => [...document.querySelectorAll("input")].some((i) => i.value === "2048"), null, { timeout: 5000 }).catch(() => {});
  check((await sizeBox.inputValue()) === "2048", "a saved PNG size comes back after a reload", await sizeBox.inputValue());
  const [big] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download PNG" }).click()]);
  // Width and height sit at bytes 16-23 of a PNG (the IHDR chunk).
  const head = (await import("node:fs")).readFileSync(await big.path());
  const dims = [head.readUInt32BE(16), head.readUInt32BE(20)];
  check(dims[0] === 2048 && dims[1] === 2048, "the PNG download uses the saved size", dims.join("x"));
  {
    // Decode the downloaded file itself, on a blank page (no CSP there).
    const blank = await ctx.newPage();
    const px = await blank.evaluate(async (src) => {
      const img = new Image();
      img.src = src;
      await img.decode();
      const c = document.createElement("canvas");
      c.width = c.height = 800;
      const g = c.getContext("2d");
      g.drawImage(img, 0, 0, 800, 800);
      return Array.from(g.getImageData(0, 0, 800, 800).data);
    }, `data:image/png;base64,${head.toString("base64")}`);
    await blank.close();
    check(jsQR(Uint8ClampedArray.from(px), 800, 800)?.data === "https://example.com/second", "the exact-size PNG download scans, bulb and all");
  }

  // Delete one code.
  await page.getByRole("button", { name: `Delete ${evil}`, exact: true }).click();
  await page.getByRole("dialog", { name: "Delete this code?" }).getByRole("button", { name: "Delete" }).click();
  await page.getByText(evil, { exact: true }).waitFor({ state: "detached" });
  check(true, "a code can be deleted");

  // Share a code: a handle first, then a short name, then switch it on. A
  // stranger opens the handle's page, filters, opens the code; then it's unshared.
  const handle = `e2e-${Math.random().toString(16).slice(2, 10)}`;
  await page.getByRole("button", { name: "Share My site", exact: true }).click();
  const shareDlg = page.getByRole("dialog", { name: "Share “My site”" });
  await shareDlg.getByText("Choose a handle in your profile first").waitFor();
  await page.waitForTimeout(400); // let the previous dialog finish fading out
  await page.screenshot({ path: `${SHOTS}/10-share-needs-handle.png` });
  await shareDlg.getByRole("button", { name: "Choose a handle" }).click();
  const profDlg = page.getByRole("dialog", { name: "Your profile" });
  const handleBox = profDlg.getByRole("textbox", { name: "Public handle", exact: true });
  await handleBox.fill("Admin");
  await profDlg.getByRole("button", { name: "Save profile" }).click();
  check(await profDlg.getByText("That handle is reserved").first().isVisible(), "a reserved handle is refused in the profile");
  await handleBox.fill(`@${handle.toUpperCase()}`);
  check(await profDlg.getByText(`/@${handle}`).first().isVisible(), "the profile previews the public address, lower-cased");
  await profDlg.getByRole("button", { name: "Save profile" }).click();
  await profDlg.getByText("Profile saved.").waitFor();
  check((await profDlg.getByRole("switch", { name: "Share new codes by default" }).isChecked()) === false, "share-by-default is off unless switched on");
  await page.screenshot({ path: `${SHOTS}/11-profile-handle.png` });
  await page.keyboard.press("Escape");
  await profDlg.waitFor({ state: "detached" });

  await page.getByRole("button", { name: "Share My site", exact: true }).click();
  const shareSwitch = shareDlg.getByRole("switch", { name: "Share this code" });
  await shareSwitch.waitFor();
  check((await shareSwitch.isChecked()) === false, "a code is not shared until switched on");
  const nameBox = shareDlg.getByRole("textbox", { name: "Short name in the address", exact: true });
  check((await nameBox.inputValue()) === "my-site", "the short name starts from the label", await nameBox.inputValue());
  await nameBox.fill("Mine");
  await shareDlg.getByRole("checkbox", { name: /Show my display name/ }).check();
  await shareSwitch.click();
  const linkBox = shareDlg.getByRole("textbox", { name: "Link", exact: true });
  await linkBox.waitFor();
  const link = await linkBox.inputValue();
  check(link === `${BASE}/@${handle}/mine`, "sharing gives an address you can say out loud: /@handle/name", link);
  await shareDlg.getByRole("button", { name: "Copy link" }).click();
  await shareDlg.getByText("Link copied").waitFor();
  check((await page.evaluate(() => navigator.clipboard.readText())) === link, "Copy link puts the address on the clipboard");
  await page.screenshot({ path: `${SHOTS}/12-share-dialog.png` });
  await shareDlg.getByRole("button", { name: "Done" }).click();
  check(await page.getByText("Shared", { exact: true }).isVisible(), "a shared code is badged in the list");

  {
    const { ctx: sctx, page: spage } = await session("stranger", { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const listRes = await spage.goto(`${BASE}/@${handle}`);
    check(listRes.status() === 200 && /noindex/.test(listRes.headers()["x-robots-tag"] ?? ""), "the handle's page loads without a redirect and is noindex");
    await spage.getByRole("heading", { level: 1, name: `@${handle}` }).waitFor();
    check((await spage.getByRole("link", { name: "My site" }).count()) === 1 && !(await spage.content()).includes("example.com/first"), "the handle's page lists only the shared code");
    await spage.getByRole("searchbox", { name: "Filter shared codes" }).fill("nothing-like-this");
    check(await spage.getByText("No codes match").isVisible(), "the handle's page has a working filter");
    await spage.getByRole("searchbox", { name: "Filter shared codes" }).fill("site");
    await spage.screenshot({ path: `${SHOTS}/13-handle-page-phone.png`, fullPage: true });
    await spage.getByRole("link", { name: "My site" }).click();
    await spage.getByRole("heading", { level: 1, name: "My site" }).waitFor();
    check(spage.url() === link, "a listed code opens at its own address");
    check(await spage.getByText("Shared by Tester").isVisible(), "the stranger sees the chosen display name");
    check((await scanPreview(spage)) === "https://example.com/second", "the shared code scans back to its address");
    check(await spage.getByRole("link", { name: "https://example.com/second" }).isVisible(), "the address is shown as a link the visitor chooses to follow");
    check(spage.url() === link, "the shared page never redirects on its own");
    check(await spage.getByText("We don't check where codes lead").isVisible(), "the shared page warns that codes aren't checked");
    check(!(await spage.content()).includes("demo-"), "the shared page carries no account email");
    await spage.screenshot({ path: `${SHOTS}/14-shared-phone.png`, fullPage: true });

    await page.getByRole("button", { name: "Share My site", exact: true }).click();
    await shareSwitch.click();
    await linkBox.waitFor({ state: "detached" });
    await shareDlg.getByRole("button", { name: "Done" }).click();
    expected = [/status of 404/];
    await spage.reload();
    await spage.getByRole("heading", { level: 1, name: "This code isn't shared" }).waitFor();
    check(true, "after switching sharing off, the address says \"This code isn't shared\"");
    await spage.screenshot({ path: `${SHOTS}/15-share-off.png` });
    await spage.goto(`${BASE}/@${handle}`);
    await spage.getByRole("heading", { level: 1, name: "Nothing shared here" }).waitFor();
    check(true, "with nothing shared, the handle's page lists nothing");
    expected = [];
    await sctx.close();
  }

  // Restore the export taken before the delete: the deleted code comes back,
  // the one still here is skipped.
  await page.getByRole("button", { name: "Account menu" }).click();
  await page.getByRole("menuitem", { name: "Profile and data" }).click();
  await prof.locator('input[type="file"]').setInputFiles(await exp.path());
  await prof.getByText("Added 1 code. 1 was already here.").waitFor();
  check(true, "restoring a download adds what's missing and skips what's there");
  await page.screenshot({ path: `${SHOTS}/16-restore.png` });
  await page.keyboard.press("Escape");
  await prof.waitFor({ state: "detached" });
  const main = page.locator("#main");
  await main.getByText(evil, { exact: true }).waitFor();
  check((await page.evaluate(() => window.__xss)) === undefined, "a restored label still shows as text and never runs");

  // Quick filter.
  const filter = page.getByRole("searchbox", { name: "Filter your codes" });
  await filter.fill("SITE");
  await page.getByText("1 of 2 shown").waitFor();
  check((await main.getByText(evil, { exact: true }).count()) === 0 && (await main.getByText("My site", { exact: true }).isVisible()), "the filter narrows the list by label, any case");
  await filter.fill("example.com/first");
  check(await main.getByText(evil, { exact: true }).isVisible(), "the filter matches the address too");
  await filter.fill("nothing-like-this");
  await page.getByText("No codes match").waitFor();
  await page.screenshot({ path: `${SHOTS}/17-filter.png` });
  await filter.press("Escape");
  check((await filter.inputValue()) === "" && (await main.getByText("My site", { exact: true }).isVisible()), "Escape clears the filter");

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
  // "Get" in the footer: a code for the app itself, always the production address.
  await page.getByRole("button", { name: "Get", exact: true }).click();
  const getDialog = page.getByRole("dialog", { name: "Get QR by Amhazing" });
  await getDialog.waitFor();
  await getDialog.getByRole("img", { name: "QR code for https://qr.amhazing.com/", exact: true }).waitFor();
  await page.waitForTimeout(400);
  check((await scanPreview(page)) === "https://qr.amhazing.com/", "Get: the app's own code scans to the production address");
  check(await getDialog.getByRole("button", { name: "Copy address", exact: true }).isVisible(), "Get: offers to copy the address");
  await page.screenshot({ path: `${SHOTS}/18-get-app-phone.png` });
  await page.keyboard.press("Escape");
  await getDialog.waitFor({ state: "hidden" });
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
