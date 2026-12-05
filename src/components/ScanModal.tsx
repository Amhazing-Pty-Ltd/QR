import { Alert, Button, FileButton, Group, Loader, Modal, PasswordInput, Stack, Text, TextInput } from "@mantine/core";
import { useMediaQuery } from "@mantine/hooks";
import { IconAlertTriangle, IconBookmark, IconCamera, IconCopy, IconExternalLink, IconPhoto, IconQrcode, IconShare } from "@tabler/icons-react";
import { useEffect, useRef, useState } from "react";
import { MAX_LABEL_LENGTH } from "../../shared/limits";
import { analyseScan, type Scan } from "../../shared/scan";
import { cameraError, decodeFile, drawScaled, getDecoder } from "../scan";
import { Address } from "./Address";

interface Props {
  opened: boolean;
  onClose: () => void;
  /** Save a bookmark to the account, or undefined when signed out. */
  onBookmark?: (url: string, label: string) => Promise<void>;
  /** Put an address in the generator. */
  onMakeCode: (url: string) => void;
}

/**
 * The scanner. The camera runs only while this is open and showing the
 * viewfinder; it stops the moment a code is read or the dialog closes. Frames
 * are decoded in this tab and never leave the device.
 */
export function ScanModal({ opened, onClose, onBookmark, onMakeCode }: Props) {
  const phone = useMediaQuery("(max-width: 36em)", false, { getInitialValueInEffect: false });
  const [result, setResult] = useState<Scan | null>(null);
  const [cameraMsg, setCameraMsg] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [photoMsg, setPhotoMsg] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);

  const reset = () => {
    setResult(null);
    setPhotoMsg(null);
  };
  // Start fresh each time it opens. (Resetting on close instead would flash
  // the viewfinder, and restart the camera, while the dialog fades out.)
  useEffect(() => {
    if (opened) {
      setResult(null);
      setPhotoMsg(null);
      setCameraMsg(null);
    }
  }, [opened]);
  const close = onClose;

  // Camera on while the viewfinder shows; off on a result, on close, on unmount.
  useEffect(() => {
    if (!opened || result) return;
    let cancelled = false;
    let stream: MediaStream | null = null;
    let timer = 0;
    const canvas = document.createElement("canvas");
    (async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraMsg("This browser can't use the camera here. Scan a photo instead.");
        return;
      }
      setStarting(true);
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false });
      } catch (e) {
        if (!cancelled) setCameraMsg(cameraError(e));
        return;
      } finally {
        if (!cancelled) setStarting(false);
      }
      if (cancelled) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      setCameraMsg(null);
      const video = videoRef.current!;
      video.srcObject = stream;
      await video.play().catch(() => {});
      const decode = await getDecoder();
      const tick = async () => {
        if (cancelled) return;
        if (video.readyState >= 2 && video.videoWidth) {
          drawScaled(canvas, video, video.videoWidth, video.videoHeight, 720);
          const text = await decode(canvas).catch(() => null);
          if (cancelled) return;
          if (text) {
            navigator.vibrate?.(50);
            setResult(analyseScan(text));
            return;
          }
        }
        timer = window.setTimeout(tick, 150);
      };
      void tick();
    })();
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
      if (videoRef.current) videoRef.current.srcObject = null;
    };
  }, [opened, result]);

  const fromPhoto = async (file: File | null) => {
    if (!file) return;
    setPhotoMsg(null);
    try {
      const text = await decodeFile(file);
      if (text) setResult(analyseScan(text));
      else setPhotoMsg("No QR code found in that picture. Try one where the code is larger and in focus.");
    } catch {
      setPhotoMsg("That picture couldn't be read.");
    }
  };

  return (
    <Modal opened={opened} onClose={close} title={result ? "What the code says" : "Scan a QR code"} fullScreen={!!phone} centered size="md">
      {result ? (
        <ScanResult scan={result} onAgain={reset} onBookmark={onBookmark} onMakeCode={(u) => { onMakeCode(u); close(); }} />
      ) : (
        <Stack gap="sm">
          {cameraMsg ? (
            <Alert color="amyellow" variant="light" icon={<IconCamera size={18} />}>
              {cameraMsg}
            </Alert>
          ) : (
            <div className="viewfinder">
              <video ref={videoRef} playsInline muted aria-label="Camera view" />
              {starting && <Loader className="viewfinder-wait" aria-label="Starting the camera" />}
            </div>
          )}
          <Text size="sm" c="dimmed" ta="center">
            Point the camera at a QR code. Nothing opens until you choose.
          </Text>
          <Group justify="center">
            <FileButton accept="image/*" onChange={(f) => void fromPhoto(f)}>
              {(props) => (
                <Button variant="default" leftSection={<IconPhoto size={18} />} {...props}>
                  Scan a photo
                </Button>
              )}
            </FileButton>
          </Group>
          {photoMsg && (
            <Text size="sm" ta="center" role="status">
              {photoMsg}
            </Text>
          )}
        </Stack>
      )}
    </Modal>
  );
}

function ScanResult({ scan, onAgain, onBookmark, onMakeCode }: { scan: Scan; onAgain: () => void; onBookmark?: Props["onBookmark"]; onMakeCode: (url: string) => void }) {
  const [note, setNote] = useState<string | null>(null);
  const [label, setLabel] = useState("");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const copy = async (text: string, what: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setNote(`Copied the ${what}.`);
    } catch {
      setNote("Copying didn't work here. Select the text and copy it instead.");
    }
  };
  const status = note && (
    <Text size="sm" c="dimmed" role="status">
      {note}
    </Text>
  );
  const again = (
    <Button variant="subtle" leftSection={<IconCamera size={18} />} onClick={onAgain}>
      Scan another
    </Button>
  );

  if (scan.kind === "wifi") {
    return (
      <Stack gap="sm">
        <Text size="sm">A Wi-Fi network. Join it from your phone's Wi-Fi settings with these details.</Text>
        <TextInput label="Network" value={scan.ssid} readOnly />
        <Text size="sm">
          Security: {scan.security}
          {scan.hidden ? " (hidden network)" : ""}
        </Text>
        {scan.password !== null && <PasswordInput label="Password" value={scan.password} readOnly />}
        <Group gap="xs">
          {scan.password !== null && (
            <Button variant="default" leftSection={<IconCopy size={18} />} onClick={() => void copy(scan.password!, "password")}>
              Copy password
            </Button>
          )}
          {again}
        </Group>
        {status}
      </Stack>
    );
  }

  if (scan.kind === "text") {
    return (
      <Stack gap="sm">
        <Alert color="gray" variant="light">
          {scan.note}
        </Alert>
        <Text size="sm" className="scanned-text" style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
          {scan.text}
        </Text>
        <Group gap="xs">
          <Button variant="default" leftSection={<IconCopy size={18} />} onClick={() => void copy(scan.text, "text")}>
            Copy
          </Button>
          {again}
        </Group>
        {status}
      </Stack>
    );
  }

  const canShare = typeof navigator !== "undefined" && "share" in navigator;
  return (
    <Stack gap="sm">
      <Text size="sm">This code opens:</Text>
      <Address url={scan.url} size="md" />
      <Text size="sm" c="dimmed">
        Check the part in bold is the site you expect.
      </Text>
      {scan.warnings.length > 0 && (
        <Alert color="amyellow" variant="light" icon={<IconAlertTriangle size={18} />} title="Take care">
          <Stack gap={4}>
            {scan.warnings.map((w) => (
              <Text key={w} size="sm">
                {w}
              </Text>
            ))}
          </Stack>
        </Alert>
      )}
      <Group gap="xs">
        <Button component="a" href={scan.url} target="_blank" rel="noopener noreferrer" leftSection={<IconExternalLink size={18} />}>
          Open
        </Button>
        <Button variant="default" leftSection={<IconCopy size={18} />} onClick={() => void copy(scan.url, "address")}>
          Copy
        </Button>
        {canShare && (
          <Button variant="default" leftSection={<IconShare size={18} />} onClick={() => void navigator.share({ url: scan.url }).catch(() => {})}>
            Share
          </Button>
        )}
        <Button variant="default" leftSection={<IconQrcode size={18} />} onClick={() => onMakeCode(scan.url)}>
          Make a code
        </Button>
      </Group>
      {onBookmark ? (
        saved ? (
          <Text size="sm" role="status">
            Bookmarked. It's in Bookmarks on every device you sign in on.
          </Text>
        ) : (
          <Group gap="xs" align="flex-end">
            <TextInput label="Bookmark as" placeholder={scan.host} value={label} maxLength={MAX_LABEL_LENGTH} onChange={(e) => setLabel(e.currentTarget.value)} style={{ flex: 1 }} />
            <Button
              variant="default"
              leftSection={<IconBookmark size={18} />}
              loading={saving}
              onClick={async () => {
                setSaving(true);
                setNote(null);
                try {
                  await onBookmark(scan.url, label.trim());
                  setSaved(true);
                } catch (e) {
                  setNote(e instanceof Error ? e.message : "The bookmark wasn't saved.");
                } finally {
                  setSaving(false);
                }
              }}
            >
              Bookmark
            </Button>
          </Group>
        )
      ) : (
        <Text size="sm" c="dimmed">
          Sign in to bookmark addresses and open them on your other devices.
        </Text>
      )}
      <Group>{again}</Group>
      {status}
    </Stack>
  );
}
