import { Button, Group, Modal, Stack, Text } from "@mantine/core";
import { IconCopy, IconDownload, IconShare } from "@tabler/icons-react";
import { useMemo, useState } from "react";
import { DEFAULT_STYLE, type QrStyle } from "../../shared/types";
import { downloadBlob, makeMatrix, toPngBlob } from "../qr";
import { QrPreview } from "./QrPreview";

/**
 * The address people are given is always production's, even on the dev site:
 * the dev site is never handed out.
 */
export const APP_ADDRESS = "https://qr.amhazing.com/";
const STYLE: QrStyle = { ...DEFAULT_STYLE, logo: true, ecc: "H" };

/** "Get": a code for this app, so someone can scan it from your screen. */
export function GetAppModal({ opened, onClose }: { opened: boolean; onClose: () => void }) {
  const matrix = useMemo(() => makeMatrix(APP_ADDRESS, STYLE), []);
  const [note, setNote] = useState<string | null>(null);
  const canShare = typeof navigator !== "undefined" && "share" in navigator;
  const run = async (fn: () => Promise<void>) => {
    setNote(null);
    try {
      await fn();
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") return;
      setNote("That didn't work. Copy the address instead.");
    }
  };

  return (
    <Modal opened={opened} onClose={() => { setNote(null); onClose(); }} title="Get QR by Amhazing" centered>
      <Stack gap="sm" align="center">
        <Text size="sm" ta="center">
          Scan this code with a phone camera to open the app. Add it to the home screen from there.
        </Text>
        <QrPreview matrix={matrix} style={STYLE} label={`QR code for ${APP_ADDRESS}`} className="qr-frame" />
        <Text fw={700} ta="center">
          qr.amhazing.com
        </Text>
        <Group justify="center" gap="xs">
          <Button
            variant="default"
            leftSection={<IconCopy size={18} />}
            onClick={() =>
              run(async () => {
                await navigator.clipboard.writeText(APP_ADDRESS);
                setNote("Copied the address.");
              })
            }
          >
            Copy address
          </Button>
          {canShare && (
            <Button variant="default" leftSection={<IconShare size={18} />} onClick={() => run(() => navigator.share({ title: "QR by Amhazing", url: APP_ADDRESS }))}>
              Share
            </Button>
          )}
          <Button variant="default" leftSection={<IconDownload size={18} />} onClick={() => run(async () => downloadBlob(await toPngBlob(matrix, STYLE, 1024), "qr-amhazing-com.png"))}>
            PNG
          </Button>
        </Group>
        {note && (
          <Text size="sm" c="dimmed" role="status">
            {note}
          </Text>
        )}
      </Stack>
    </Modal>
  );
}
