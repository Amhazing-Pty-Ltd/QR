import { Accordion, Alert, Button, Card, ColorInput, FileButton, Group, Image, SegmentedControl, Select, Stack, Switch, Text, TextInput, Title } from "@mantine/core";
import { IconCopy, IconDeviceFloppy, IconDownload, IconPhotoUp, IconShare } from "@tabler/icons-react";
import { useMemo, useState } from "react";
import { MAX_LABEL_LENGTH } from "../../shared/limits";
import { PNG_SIZES, type Ecc, type PngSize, type QrStyle } from "../../shared/types";
import { normaliseUrl, scanWarning } from "../../shared/validate";
import { downloadBlob, fileNameFor, makeMatrix, toPngBlob, toSvgFile } from "../qr";
import { LOGO_TYPES, prepareLogo } from "../logo";
import { QrPreview } from "./QrPreview";

interface Props {
  text: string;
  onText: (t: string) => void;
  style: QrStyle;
  onStyle: (s: QrStyle) => void;
  /** Present when signed in. */
  onSave?: (label: string, url: string) => Promise<void>;
  onSignIn?: () => void;
  /** Your own centre logo, kept on this device only; null means the Amhazing bulb. */
  logoSrc: string | null;
  /** Store or clear it. Returns false if the browser wouldn't keep it. */
  onLogo: (dataUrl: string | null) => boolean;
}

const SIZES = PNG_SIZES.map(String);

export function Generator({ text, onText, style, onStyle, onSave, onSignIn, logoSrc, onLogo }: Props) {
  const [logoNote, setLogoNote] = useState<{ ok: boolean; msg: string } | null>(null);
  const pickLogo = async (file: File) => {
    setLogoNote(null);
    try {
      const data = await prepareLogo(file);
      const kept = onLogo(data);
      onStyle({ ...style, logo: true, ecc: "H" });
      setLogoNote(kept ? { ok: true, msg: "Your logo is in the centre. It stays on this device." } : { ok: false, msg: "Your logo is in use, but this browser won't keep it after you close the page." });
    } catch (e) {
      setLogoNote({ ok: false, msg: e instanceof Error ? e.message : "That image didn't work." });
    }
  };
  const [label, setLabel] = useState("");
  const [note, setNote] = useState<{ ok: boolean; msg: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const parsed = useMemo(() => (text.trim() ? normaliseUrl(text) : null), [text]);
  const built = useMemo(() => {
    if (!parsed?.ok) return null;
    try {
      return { matrix: makeMatrix(parsed.value, style), error: null };
    } catch (e) {
      return { matrix: null, error: e instanceof Error ? e.message : "Couldn't make that code." };
    }
  }, [parsed, style]);
  const url = parsed?.ok ? parsed.value : null;
  const warning = scanWarning(style);
  const canShareFiles = typeof navigator !== "undefined" && "canShare" in navigator;
  const canCopy = typeof window !== "undefined" && "ClipboardItem" in window;

  const png = () => toPngBlob(built!.matrix!, style, style.size, logoSrc);
  const run = async (fn: () => Promise<void>) => {
    setNote(null);
    try {
      await fn();
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") return; // share sheet dismissed
      setNote({ ok: false, msg: e instanceof Error ? e.message : "That didn't work." });
    }
  };

  const save = async () => {
    if (!onSave || !url) return;
    setBusy(true);
    await run(async () => {
      await onSave(label.trim() || new URL(url).hostname, url);
      setLabel("");
      setNote({ ok: true, msg: "Saved to your codes." });
    });
    setBusy(false);
  };

  return (
    <Card withBorder padding="lg" component="section" aria-labelledby="make-heading">
      <Title order={2} size="h3" id="make-heading" mb="sm">
        Make a QR code
      </Title>
      <Stack gap="md">
        <TextInput
          label="Web address"
          placeholder="https://example.com/page"
          value={text}
          onChange={(e) => onText(e.currentTarget.value)}
          inputMode="url"
          autoComplete="url"
          autoCapitalize="none"
          spellCheck={false}
          error={parsed && !parsed.ok ? parsed.error : built?.error ?? undefined}
          size="md"
        />

        {built?.matrix && url ? (
          <>
            <QrPreview matrix={built.matrix} style={style} label={`QR code for ${url}`} className="qr-frame" logoSrc={logoSrc} />
            <Text size="sm" ta="center" c="dimmed" className="break-all">
              Opens <Text span fw={700} c="var(--mantine-color-text)">{url}</Text>
            </Text>
            {warning && (
              <Alert color="orange" variant="light" title="This may not scan">
                {warning}
              </Alert>
            )}
            <Group justify="center" gap="xs">
              <Button leftSection={<IconDownload size={18} />} onClick={() => run(async () => downloadBlob(await png(), fileNameFor(url, "png")))}>
                Download PNG
              </Button>
              <Button
                variant="default"
                leftSection={<IconDownload size={18} />}
                onClick={() => run(async () => downloadBlob(new Blob([await toSvgFile(built.matrix!, style, logoSrc)], { type: "image/svg+xml" }), fileNameFor(url, "svg")))}
              >
                SVG
              </Button>
              {canCopy && (
                <Button
                  variant="default"
                  leftSection={<IconCopy size={18} />}
                  onClick={() =>
                    run(async () => {
                      await navigator.clipboard.write([new ClipboardItem({ "image/png": png() })]);
                      setNote({ ok: true, msg: "Copied the image." });
                    })
                  }
                >
                  Copy
                </Button>
              )}
              {canShareFiles && (
                <Button
                  variant="default"
                  leftSection={<IconShare size={18} />}
                  onClick={() =>
                    run(async () => {
                      const file = new File([await png()], fileNameFor(url, "png"), { type: "image/png" });
                      if (!navigator.canShare({ files: [file] })) throw new Error("This device can't share images.");
                      await navigator.share({ files: [file], title: "QR code" });
                    })
                  }
                >
                  Share
                </Button>
              )}
            </Group>
          </>
        ) : (
          <Text c="dimmed" ta="center" py="xl">
            Type or paste a web address and its code appears here. It's made on your device; nothing is sent anywhere.
          </Text>
        )}

        {note && (
          <Alert color={note.ok ? "teal" : "red"} variant="light" role={note.ok ? "status" : "alert"}>
            {note.msg}
          </Alert>
        )}

        {url &&
          (onSave ? (
            <Group align="flex-end" gap="xs" wrap="nowrap">
              <TextInput
                label="Label"
                placeholder={(() => {
                  try {
                    return new URL(url).hostname;
                  } catch {
                    return "";
                  }
                })()}
                value={label}
                onChange={(e) => setLabel(e.currentTarget.value)}
                maxLength={MAX_LABEL_LENGTH}
                style={{ flex: 1 }}
              />
              <Button leftSection={<IconDeviceFloppy size={18} />} onClick={save} loading={busy} variant="default">
                Save
              </Button>
            </Group>
          ) : (
            onSignIn && (
              <Text size="sm" c="dimmed">
                <Button variant="subtle" size="compact-sm" onClick={onSignIn}>
                  Sign in
                </Button>{" "}
                to keep this code and set a default.
              </Text>
            )
          ))}

        <Accordion variant="contained">
          <Accordion.Item value="style">
            <Accordion.Control>Style and size</Accordion.Control>
            <Accordion.Panel>
              <Stack gap="sm">
                <Group grow>
                  <ColorInput label="Code colour" value={style.fg} onChange={(fg) => /^#[0-9a-f]{6}$/i.test(fg) && onStyle({ ...style, fg: fg.toLowerCase() })} format="hex" />
                  <ColorInput label="Background" value={style.bg} onChange={(bg) => /^#[0-9a-f]{6}$/i.test(bg) && onStyle({ ...style, bg: bg.toLowerCase() })} format="hex" />
                </Group>
                <div>
                  <Text size="sm" fw={500} mb={4} id="ecc-label">
                    Error correction
                  </Text>
                  <SegmentedControl
                    aria-labelledby="ecc-label"
                    fullWidth
                    value={style.ecc}
                    disabled={style.logo}
                    onChange={(v) => onStyle({ ...style, ecc: v as Ecc })}
                    data={[
                      { value: "L", label: "Low" },
                      { value: "M", label: "Medium" },
                      { value: "Q", label: "Quartile" },
                      { value: "H", label: "High" },
                    ]}
                  />
                  <Text size="xs" c="dimmed" mt={4}>
                    Higher levels survive scratches and smudges but make a denser code.
                  </Text>
                </div>
                <Switch
                  label={logoSrc ? "Your logo in the centre (uses High error correction)" : "Amhazing bulb in the centre (uses High error correction)"}
                  checked={style.logo}
                  onChange={(e) => onStyle({ ...style, logo: e.currentTarget.checked, ecc: e.currentTarget.checked ? "H" : style.ecc })}
                />
                <Group gap="sm" wrap="nowrap" align="center">
                  <Image src={logoSrc ?? "/bulb.svg"} alt={logoSrc ? "Your logo" : "The Amhazing bulb"} w={40} h={40} fit="contain" radius="sm" bd="1px solid var(--mantine-color-default-border)" />
                  <Group gap="xs">
                    <FileButton accept={LOGO_TYPES.join(",")} onChange={(f) => f && void pickLogo(f)}>
                      {(props) => (
                        <Button {...props} size="compact-sm" variant="default" leftSection={<IconPhotoUp size={16} />}>
                          {logoSrc ? "Change your logo" : "Use your own logo"}
                        </Button>
                      )}
                    </FileButton>
                    {logoSrc && (
                      <Button
                        size="compact-sm"
                        variant="subtle"
                        onClick={() => {
                          onLogo(null);
                          setLogoNote({ ok: true, msg: "Back to the Amhazing bulb." });
                        }}
                      >
                        Use the bulb
                      </Button>
                    )}
                  </Group>
                </Group>
                <Text size="xs" c="dimmed">
                  A PNG, JPEG or WebP image. It stays on this device: it's never uploaded, and codes you share show the bulb. Check the code still scans
                  after you add one.
                </Text>
                {logoNote && (
                  <Text size="sm" c={logoNote.ok ? "teal" : "red"} role={logoNote.ok ? "status" : "alert"}>
                    {logoNote.msg}
                  </Text>
                )}
                <Select label="PNG size (pixels)" data={SIZES} value={String(style.size)} onChange={(v) => v && onStyle({ ...style, size: Number(v) as PngSize })} allowDeselect={false} w={180} />
              </Stack>
            </Accordion.Panel>
          </Accordion.Item>
        </Accordion>
      </Stack>
    </Card>
  );
}
