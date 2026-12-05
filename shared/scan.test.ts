import { describe, expect, it } from "vitest";
import { analyseScan, registrableDomain } from "./scan";

describe("analyseScan", () => {
  it("offers a plain https address with no warnings", () => {
    const s = analyseScan("https://www.example.com.au/menu?table=4");
    expect(s).toMatchObject({ kind: "url", url: "https://www.example.com.au/menu?table=4", host: "www.example.com.au", domain: "example.com.au", warnings: [] });
  });
  it("warns about http, other alphabets, bare numbers, shorteners and ports", () => {
    const warn = (t: string) => (analyseScan(t) as { warnings: string[] }).warnings.join(" ");
    expect(warn("http://example.com/")).toMatch(/isn't secure/);
    expect(warn("https://аpple.com/")).toMatch(/another alphabet/); // Cyrillic "а"
    expect(warn("https://203.0.113.9/login")).toMatch(/bare number/);
    expect(warn("https://bit.ly/abc")).toMatch(/shortener/);
    expect(warn("https://example.com:8443/")).toMatch(/unusual port/);
  });
  it("never offers scripts, data or file addresses as links", () => {
    for (const t of ["javascript:alert(1)", "JavaScript:alert(1)", "data:text/html,<script>alert(1)</script>", "file:///etc/passwd", "vbscript:x"]) {
      const s = analyseScan(t);
      expect(s.kind).toBe("text");
      expect((s as { note: string }).note).toMatch(/never opened/);
    }
  });
  it("refuses a link with a fake name in front of the real host", () => {
    const s = analyseScan("https://www.mybank.com.au@evil.example/login");
    expect(s.kind).toBe("text");
    expect((s as { note: string }).note).toMatch(/fake name/);
  });
  it("refuses hidden direction-changing characters and shows them", () => {
    const s = analyseScan("https://example.com/‮gnp.exe");
    expect(s.kind).toBe("text");
    expect((s as { text: string }).text).toContain("�");
  });
  it("reads Wi-Fi logins, including escaped characters", () => {
    expect(analyseScan("WIFI:T:WPA;S:Cafe\\;Guest;P:p\\:ss\\\\word;H:true;;")).toEqual({ kind: "wifi", ssid: "Cafe;Guest", password: "p:ss\\word", security: "WPA", hidden: true });
    expect(analyseScan("WIFI:T:nopass;S:Open;;")).toMatchObject({ kind: "wifi", password: null, security: "None" });
  });
  it("says what other codes hold, as text to copy", () => {
    expect(analyseScan("mailto:someone@example.com")).toMatchObject({ kind: "text", note: expect.stringMatching(/email/) });
    expect(analyseScan("BEGIN:VCARD\nFN:Jo\nEND:VCARD")).toMatchObject({ kind: "text", note: expect.stringMatching(/contact card/) });
    expect(analyseScan("example.com")).toMatchObject({ kind: "text", note: expect.stringMatching(/not a web address/) });
  });
  it("keeps line breaks in text but marks other hidden characters", () => {
    const s = analyseScan("line one\nline two\u0007");
    expect((s as { text: string }).text).toBe("line one\nline two�");
  });
});

describe("registrableDomain", () => {
  it("finds the owner's part of a host name", () => {
    expect(registrableDomain("shop.example.com.au")).toBe("example.com.au");
    expect(registrableDomain("a.b.example.com")).toBe("example.com");
    expect(registrableDomain("example.co.uk")).toBe("example.co.uk");
    expect(registrableDomain("localhost")).toBe("localhost");
    expect(registrableDomain("203.0.113.9")).toBe("203.0.113.9");
  });
});
