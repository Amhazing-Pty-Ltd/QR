import { Text } from "@mantine/core";
import { registrableDomain } from "../../shared/scan";

/**
 * A web address with the part that says who owns it in bold
 * (shop.<b>example.com.au</b>/menu), so a look-alike stands out. Plain text
 * only: React escapes it, and it is never turned into markup.
 */
export function Address({ url, size = "sm" }: { url: string; size?: string }) {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return <Text size={size} style={{ overflowWrap: "anywhere" }}>{url}</Text>;
  }
  const host = u.hostname;
  const domain = registrableDomain(host);
  const sub = host.endsWith(domain) ? host.slice(0, host.length - domain.length) : "";
  const rest = url.slice(url.indexOf(host) + host.length);
  return (
    <Text size={size} style={{ overflowWrap: "anywhere" }} className="address">
      <Text span c="dimmed" inherit>
        {u.protocol}//{sub}
      </Text>
      <Text span fw={700} inherit>
        {domain}
      </Text>
      <Text span c="dimmed" inherit>
        {rest === "/" ? "" : rest}
      </Text>
    </Text>
  );
}
