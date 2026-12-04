import { describe, expect, it } from "vitest";
import { MAX_LABEL_LENGTH, MAX_URL_LENGTH } from "./limits";
import { cleanDisplayName, cleanLabel, contrast, firstUrlIn, normaliseUrl, parseStyle, scanWarning } from "./validate";

const ok = (r: { ok: boolean }) => r.ok;

describe("normaliseUrl", () => {
  it("adds https to a bare domain", () => {
    expect(normaliseUrl("example.com/a b")).toEqual({ ok: true, value: "https://example.com/a%20b" });
  });
  it("keeps http and https", () => {
    expect(normaliseUrl("http://example.com")).toEqual({ ok: true, value: "http://example.com/" });
    expect(normaliseUrl(" https://Example.COM/x?y=1#z ")).toEqual({ ok: true, value: "https://example.com/x?y=1#z" });
  });
  it("punycodes international domain names, so the QR holds plain ASCII", () => {
    const r = normaliseUrl("https://bücher.example/");
    expect(r).toEqual({ ok: true, value: "https://xn--bcher-kva.example/" });
  });
  it.each([
    "javascript:alert(1)",
    "JaVaScRiPt:alert(document.cookie)",
    "data:text/html,<script>alert(1)</script>",
    "vbscript:msgbox(1)",
    "file:///etc/passwd",
    "ftp://example.com",
    "mailto:someone@example.com",
  ])("refuses the %s scheme", (u) => {
    expect(ok(normaliseUrl(u))).toBe(false);
  });
  it("refuses credentials in the URL (the @ trick)", () => {
    expect(ok(normaliseUrl("https://bank.example@evil.example/login"))).toBe(false);
    expect(ok(normaliseUrl("https://user:pass@example.com"))).toBe(false);
  });
  it("refuses control and bidi-override characters", () => {
    expect(ok(normaliseUrl("https://example.com/‮gnp.exe"))).toBe(false);
    expect(ok(normaliseUrl("https://exa\u0000mple.com"))).toBe(false);
  });
  it("refuses non-strings, blanks, hostless and over-long input", () => {
    expect(ok(normaliseUrl(undefined))).toBe(false);
    expect(ok(normaliseUrl(42))).toBe(false);
    expect(ok(normaliseUrl("   "))).toBe(false);
    expect(ok(normaliseUrl("https://intranet/"))).toBe(false);
    expect(ok(normaliseUrl(`https://example.com/${"a".repeat(MAX_URL_LENGTH)}`))).toBe(false);
  });
});

describe("text fields", () => {
  it("collapses whitespace and trims", () => {
    expect(cleanLabel("  My   site ")).toEqual({ ok: true, value: "My site" });
  });
  it("keeps markup as plain text (rendering escapes it; nothing is stripped silently)", () => {
    expect(cleanLabel("<img src=x onerror=alert(1)>")).toEqual({ ok: true, value: "<img src=x onerror=alert(1)>" });
  });
  it("enforces required and maximum length", () => {
    expect(ok(cleanLabel(""))).toBe(false);
    expect(ok(cleanLabel("x".repeat(MAX_LABEL_LENGTH + 1)))).toBe(false);
    expect(cleanDisplayName("")).toEqual({ ok: true, value: "" });
  });
  it("refuses objects and arrays posing as text", () => {
    expect(ok(cleanLabel({ $ne: null }))).toBe(false);
    expect(ok(cleanLabel(["a"]))).toBe(false);
  });
});

describe("parseStyle", () => {
  it("defaults when absent", () => {
    // The bulb is on by default, so error correction defaults to H.
    expect(parseStyle(undefined)).toEqual({ ok: true, value: { fg: "#000000", bg: "#ffffff", ecc: "H", logo: true, size: 1024 } });
  });
  it("drops unknown keys (no mass assignment)", () => {
    const r = parseStyle({ fg: "#112233", bg: "#FFFFFF", ecc: "Q", logo: false, userId: "someone-else" });
    expect(r).toEqual({ ok: true, value: { fg: "#112233", bg: "#ffffff", ecc: "Q", logo: false, size: 1024 } });
  });
  it("keeps a chosen PNG size, and defaults it for styles saved before size existed", () => {
    expect(parseStyle({ size: 2048 })).toMatchObject({ ok: true, value: { size: 2048 } });
    expect(parseStyle({ fg: "#000000", bg: "#ffffff", ecc: "M", logo: false })).toMatchObject({ ok: true, value: { size: 1024, logo: false } });
  });
  it("forces H error correction with a centre logo", () => {
    expect(parseStyle({ ecc: "L", logo: true })).toMatchObject({ ok: true, value: { ecc: "H", logo: true } });
  });
  it("refuses CSS injection in colours and bad levels", () => {
    expect(ok(parseStyle({ fg: "red;background:url(//evil)" }))).toBe(false);
    expect(ok(parseStyle({ ecc: "X" }))).toBe(false);
    expect(ok(parseStyle({ logo: "yes" }))).toBe(false);
    expect(ok(parseStyle([1]))).toBe(false);
    expect(ok(parseStyle({ size: 99999 }))).toBe(false);
    expect(ok(parseStyle({ size: "1024" }))).toBe(false);
  });
});

describe("scan warnings", () => {
  it("black on white is fine", () => {
    expect(contrast("#000000", "#ffffff")).toBeCloseTo(21, 0);
    expect(scanWarning({ fg: "#000000", bg: "#ffffff", ecc: "M", logo: false, size: 1024 })).toBeNull();
  });
  it("flags inverted and low-contrast colours", () => {
    expect(scanWarning({ fg: "#ffffff", bg: "#000000", ecc: "M", logo: false, size: 1024 })).toMatch(/Swap/);
    expect(scanWarning({ fg: "#777777", bg: "#888888", ecc: "M", logo: false, size: 1024 })).toMatch(/contrast/);
  });
});

describe("firstUrlIn", () => {
  it("finds a URL in shared text", () => {
    expect(firstUrlIn("Look at this https://example.com/x?y=1 cool")).toBe("https://example.com/x?y=1");
    expect(firstUrlIn("nothing here")).toBeNull();
    expect(firstUrlIn(null)).toBeNull();
  });
});
