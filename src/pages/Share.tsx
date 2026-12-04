import { Alert, Anchor, Button, Card, Group, Loader, Stack, Text, Title } from "@mantine/core";
import { IconDownload } from "@tabler/icons-react";
import { useEffect, useMemo, useState } from "react";
import type { SharedCodeView } from "../../shared/types";
import { ApiError, client } from "../api";
import { QrPreview } from "../components/QrPreview";
import { downloadBlob, fileNameFor, makeMatrix, toPngBlob, toSvgFile } from "../qr";

type State = { kind: "loading" } | { kind: "ok"; view: SharedCodeView } | { kind: "gone" } | { kind: "offline" };

/**
 * /s/<slug>: a code someone shared. Shows the code and the address it holds,
 * and never forwards the visitor anywhere on its own: they see where it goes
 * before they choose to go there.
 */
export function SharePage({ slug }: { slug: string }) {
  const [state, setState] = useState<State>({ kind: "loading" });
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    client
      .sharedCode(slug)
      .then((view) => setState({ kind: "ok", view }))
      .catch((e) => setState(e instanceof ApiError && e.status === 404 ? { kind: "gone" } : { kind: "offline" }));
  }, [slug]);

  const matrix = useMemo(() => {
    if (state.kind !== "ok") return null;
    try {
      return makeMatrix(state.view.url, state.view.style);
    } catch {
      return null;
    }
  }, [state]);

  if (state.kind === "loading") return <Loader aria-label="Loading the shared code" mx="auto" display="block" />;

  if (state.kind !== "ok")
    return (
      <Stack gap="md">
        <Title order={1} size="h2">
          {state.kind === "gone" ? "This link doesn't work" : "Can't load this code right now"}
        </Title>
        <Text>
          {state.kind === "gone"
            ? "The person who shared it may have stopped sharing it, or the link was copied incompletely. Ask them for a new link."
            : "Check your connection, wait a minute and try again."}
        </Text>
        <Group>
          <Button component="a" href="/">
            Make your own code
          </Button>
        </Group>
      </Stack>
    );

  const { view } = state;
  const save = async (kind: "png" | "svg") => {
    if (!matrix) return;
    setNote(null);
    try {
      const blob = kind === "png" ? await toPngBlob(matrix, view.style, 1024) : new Blob([await toSvgFile(matrix, view.style)], { type: "image/svg+xml" });
      downloadBlob(blob, fileNameFor(view.url, kind));
    } catch {
      setNote("That download didn't work. Try the other format.");
    }
  };

  return (
    <Stack gap="md">
      <Stack gap={4}>
        <Title order={1} size="h2" className="break-all">
          {view.label}
        </Title>
        <Text c="dimmed">{view.sharedBy ? `Shared by ${view.sharedBy}` : "Someone shared this QR code with you."}</Text>
      </Stack>
      <Card withBorder padding="lg">
        <Stack gap="md" align="center">
          {matrix ? <QrPreview matrix={matrix} style={view.style} label={`QR code for ${view.url}`} className="qr-frame" /> : <Text>Couldn't draw this code.</Text>}
          <Stack gap={2} align="center" maw="100%">
            <Text size="sm" c="dimmed">
              It opens
            </Text>
            {/* Only http(s) addresses are ever stored (server-validated). */}
            <Anchor href={view.url} rel="noopener noreferrer nofollow" className="break-all" ta="center">
              {view.url}
            </Anchor>
          </Stack>
          <Group gap="xs" justify="center">
            <Button variant="default" leftSection={<IconDownload size={16} />} onClick={() => void save("png")} disabled={!matrix}>
              PNG
            </Button>
            <Button variant="default" leftSection={<IconDownload size={16} />} onClick={() => void save("svg")} disabled={!matrix}>
              SVG
            </Button>
          </Group>
          {note && (
            <Text c="red" size="sm" role="alert">
              {note}
            </Text>
          )}
        </Stack>
      </Card>
      <Alert variant="light" color="gray" title="Check before you open it">
        Anyone with an account can share a code. We don't check where codes lead, so make sure the address above is one you expected.
      </Alert>
      <Group>
        <Button component="a" href="/" variant="default">
          Make your own code
        </Button>
      </Group>
    </Stack>
  );
}
