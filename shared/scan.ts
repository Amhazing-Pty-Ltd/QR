// What a scanned QR code says, decided before anything is shown or opened.
// A code on a poster, a parking meter or a menu is untrusted input: anyone
// can print one, and stickers over real codes are a common scam. So nothing
// here opens anything. It sorts the text into a web address (with the reasons
// to be careful, if any), a Wi-Fi login, or plain text, and only a web address
// that passes the same checks as a saved code is ever offered as a link.
import { CONTROL, normaliseUrl } from "./validate";

export type Scan =
  | { kind: "url"; url: string; host: string; domain: string; warnings: string[] }
  | { kind: "wifi"; ssid: string; password: string | null; security: string; hidden: boolean }
  | { kind: "text"; text: string; note: string };

/** Link shorteners hide where a link really goes. */
const SHORTENERS = new Set([
  "bit.ly", "buff.ly", "cutt.ly", "goo.gl", "is.gd", "ow.ly", "rb.gy", "rebrand.ly", "shorturl.at", "t.co", "t.ly", "tiny.cc", "tinyurl.com", "qrco.de", "s.id", "v.gd",
]);

/** Second-level suffixes where the registrable name is one label further in (example.com.au). */
const SECOND_LEVEL = /^(com|net|org|edu|gov|asn|id|co|ac|govt|nhs|ltd|plc|sch)\.[a-z]{2}$/;

/**
 * The part of a host name that says who owns it: "example.com.au" for
 * "shop.example.com.au". A display aid, not a security boundary: the person
 * still decides, and the warnings below do the flagging.
 */
export function registrableDomain(host: string): string {
  if (/^[\d.]+$/.test(host) || host.startsWith("[")) return host;
  const labels = host.split(".");
  if (labels.length <= 2) return host;
  const lastTwo = labels.slice(-2).join(".");
  return SECOND_LEVEL.test(lastTwo) ? labels.slice(-3).join(".") : lastTwo;
}

const unescapeWifi = (v: string) => v.replace(/\\([\\;,:"])/g, "$1");

/** WIFI:T:WPA;S:name;P:secret;H:false;; (the format phones' camera apps read). */
function parseWifi(raw: string): Scan | null {
  if (!/^WIFI:/i.test(raw)) return null;
  const fields: Record<string, string> = {};
  // Split on ; that isn't escaped with a backslash.
  for (const part of raw.slice(5).split(/(?<!\\);/)) {
    const m = /^([A-Za-z]+):([\s\S]*)$/.exec(part);
    if (m) fields[m[1].toUpperCase()] = unescapeWifi(m[2]);
  }
  if (!fields.S) return null;
  const type = (fields.T ?? "").toUpperCase();
  return {
    kind: "wifi",
    ssid: fields.S,
    password: type === "NOPASS" || !fields.P ? null : fields.P,
    security: type === "WEP" ? "WEP" : type === "NOPASS" || !type ? "None" : "WPA",
    hidden: /^true$/i.test(fields.H ?? ""),
  };
}

/** Hidden and direction-changing characters become a visible mark, so the text reads as it is. */
const visible = (s: string) => s.replace(new RegExp(CONTROL.source.replace("\\u0000-\\u001f", "\\u0000-\\u0008\\u000b-\\u001f"), "g"), "�");

export function analyseScan(input: string): Scan {
  const raw = input.trim();
  const wifi = parseWifi(raw);
  if (wifi) return wifi;

  if (/^https?:\/\//i.test(raw)) {
    const n = normaliseUrl(raw);
    if (!n.ok) {
      const why = /user name or password/.test(n.error)
        ? "This link puts a fake name in front of its real address, a trick used to imitate other sites. It won't be opened."
        : /control characters/.test(n.error)
          ? "This link contains hidden characters that can make it read differently from where it goes. It won't be opened."
          : `This isn't a link that can be opened safely: ${n.error}`;
      return { kind: "text", text: visible(raw), note: why };
    }
    const url = new URL(n.value);
    const host = url.hostname;
    const warnings: string[] = [];
    if (url.protocol === "http:") warnings.push("This link isn't secure (http, not https). Don't enter passwords or payment details there.");
    if (host.split(".").some((l) => l.startsWith("xn--"))) {
      warnings.push("The address uses letters from another alphabet (shown as xn--). It may be imitating a site you know.");
    }
    if (/^[\d.]+$/.test(host) || host.startsWith("[")) warnings.push("The address is a bare number, not a name. Real businesses rarely use these.");
    if (SHORTENERS.has(host.replace(/^www\./, ""))) warnings.push("This is a link shortener, so the real destination isn't shown until you open it.");
    if (url.port) warnings.push(`The address uses an unusual port (${url.port}).`);
    return { kind: "url", url: n.value, host, domain: registrableDomain(host), warnings };
  }

  if (/^(javascript|data|vbscript|file|blob):/i.test(raw)) {
    return { kind: "text", text: visible(raw), note: "This code holds a script or file address. Those are never opened from a scan." };
  }
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(raw)?.[1]?.toLowerCase();
  const kinds: Record<string, string> = {
    mailto: "an email address",
    tel: "a phone number",
    sms: "a text message",
    smsto: "a text message",
    geo: "a map location",
    begin: "a contact card",
    mecard: "a contact card",
  };
  const what = scheme ? kinds[scheme] : undefined;
  return {
    kind: "text",
    text: visible(raw),
    note: what ? `This code holds ${what}. Copy it to use it.` : "This code holds text, not a web address.",
  };
}
