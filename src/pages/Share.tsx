import { Alert, Anchor, Button, Card, Group, Loader, Stack, Text, TextInput, Title, ActionIcon } from "@mantine/core";
import { IconDownload, IconSearch, IconX } from "@tabler/icons-react";
import { useEffect, useMemo, useState } from "react";
import type { QrStyle, SharedCodeView, SharedListView } from "../../shared/types";
import { ApiError, client } from "../api";
import { filterCodes } from "../components/SavedCodes";
import { QrPreview } from "../components/QrPreview";
import { downloadBlob, fileNameFor, makeMatrix, toPngBlob, toSvgFile } from "../qr";

type Load<T> = { kind: "loading" } | { kind: "ok"; view: T } | { kind: "gone" } | { kind: "offline" };

function useLoad<T>(fetcher: () => Promise<T>, key: string): Load<T> {
  const [state, setState] = useState<Load<T>>({ kind: "loading" });
  useEffect(() => {
    fetcher()
      .then((view) => setState({ kind: "ok", view }))
      .catch((e) => setState(e instanceof ApiError && e.status === 404 ? { kind: "gone" } : { kind: "offline" }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return state;
}

function NotHere({ offline, list }: { offline: boolean; list: boolean }) {
  return (
    <Stack gap="md">
      <Title order={1} size="h2">
        {offline ? "Can't load this right now" : list ? "Nothing shared here" : "This code isn't shared"}
      </Title>
      <Text>
        {offline
          ? "Check your connection, wait a minute and try again."
          : "Check the address. The person may have stopped sharing it, renamed it or changed their handle."}
      </Text>
      <Group>
        <Button component="a" href="/">
          Make your own code
        </Button>
      </Group>
    </Stack>
  );
}

const CheckFirst = () => (
  <Alert variant="light" color="gray" title="Check before you open it">
    Anyone with an account can share a code. We don't check where codes lead, so make sure the address is one you expected.
  </Alert>
);

/**
 * /@handle/name: one code someone chose to share. Shows the code and the
 * address it holds, and never forwards the visitor anywhere on its own: they
 * see where it goes before they choose to go there.
 */
export function SharePage({ handle, name }: { handle: string; name: string }) {
  const state = useLoad<SharedCodeView>(() => client.sharedCode(handle, name), `${handle}/${name}`);
  const [note, setNote] = useState<string | null>(null);
  const matrix = useMemo(() => {
    if (state.kind !== "ok") return null;
    try {
      return makeMatrix(state.view.url, state.view.style);
    } catch {
      return null;
    }
  }, [state]);

  if (state.kind === "loading") return <Loader aria-label="Loading the shared code" mx="auto" display="block" />;
  if (state.kind !== "ok") return <NotHere offline={state.kind === "offline"} list={false} />;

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
        <Text c="dimmed">
          {view.sharedBy ? `Shared by ${view.sharedBy} · ` : "Shared by "}
          <Anchor href={`/@${view.handle}`}>@{view.handle}</Anchor>
        </Text>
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
      <CheckFirst />
      <Group>
        <Button component="a" href={`/@${view.handle}`} variant="default">
          More from @{view.handle}
        </Button>
        <Button component="a" href="/" variant="default">
          Make your own code
        </Button>
      </Group>
    </Stack>
  );
}

function Thumb({ url, style }: { url: string; style: QrStyle }) {
  try {
    return <QrPreview matrix={makeMatrix(url, style)} style={style} label="" className="qr-thumb" />;
  } catch {
    return null;
  }
}

/** /@handle: the codes this person has chosen to share, with a filter. Nothing else about them. */
export function ShareListPage({ handle }: { handle: string }) {
  const state = useLoad<SharedListView>(() => client.sharedList(handle), handle);
  const [query, setQuery] = useState("");
  const shown = useMemo(() => (state.kind === "ok" ? filterCodes(state.view.codes, query) : []), [state, query]);

  if (state.kind === "loading") return <Loader aria-label="Loading shared codes" mx="auto" display="block" />;
  if (state.kind !== "ok") return <NotHere offline={state.kind === "offline"} list />;
  const { view } = state;

  return (
    <Stack gap="md">
      <Stack gap={4}>
        <Title order={1} size="h2" className="break-all">
          @{view.handle}
        </Title>
        <Text c="dimmed">
          {view.codes.length === 1 ? "1 shared code" : `${view.codes.length} shared codes`}
        </Text>
      </Stack>
      <Card withBorder padding="lg" component="section" aria-label="Shared codes">
        <Stack gap={4} mb="sm">
          <TextInput
            type="search"
            aria-label="Filter shared codes"
            placeholder="Filter by label or address"
            leftSection={<IconSearch size={16} aria-hidden />}
            rightSection={
              query ? (
                <ActionIcon variant="subtle" color="gray" aria-label="Clear the filter" onClick={() => setQuery("")}>
                  <IconX size={16} />
                </ActionIcon>
              ) : null
            }
            value={query}
            onChange={(e) => setQuery(e.currentTarget.value)}
            onKeyDown={(e) => e.key === "Escape" && setQuery("")}
            autoComplete="off"
            spellCheck={false}
          />
          <Text size="xs" c="dimmed" role="status">
            {query.trim() ? `${shown.length} of ${view.codes.length} shown` : ""}
          </Text>
        </Stack>
        {shown.length === 0 ? (
          <Text c="dimmed">No codes match “{query.trim()}”.</Text>
        ) : (
          <Stack gap="sm">
            {shown.map((c) => (
              <Group key={c.name} wrap="nowrap" gap="sm" align="flex-start">
                <Thumb url={c.url} style={view.style} />
                <Stack gap={2} style={{ flex: 1, minWidth: 0 }}>
                  <Anchor href={`/@${view.handle}/${c.name}`} fw={700}>
                    {c.label}
                  </Anchor>
                  <Text size="sm" c="dimmed" className="break-all">
                    {c.url}
                  </Text>
                </Stack>
              </Group>
            ))}
          </Stack>
        )}
      </Card>
      <CheckFirst />
      <Group>
        <Button component="a" href="/" variant="default">
          Make your own code
        </Button>
      </Group>
    </Stack>
  );
}
