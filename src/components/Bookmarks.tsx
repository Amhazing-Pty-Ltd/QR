import { ActionIcon, Button, Card, Group, Stack, Text, TextInput, Title } from "@mantine/core";
import { IconCopy, IconExternalLink, IconQrcode, IconSearch, IconTrash } from "@tabler/icons-react";
import { useMemo, useState } from "react";
import type { Bookmark } from "../../shared/types";
import { Address } from "./Address";
import { filterCodes } from "./SavedCodes";

interface Props {
  bookmarks: Bookmark[];
  onMakeCode: (url: string) => void;
  onDelete: (id: string) => Promise<void>;
  onScan: () => void;
}

const when = (iso: string) => new Date(iso).toLocaleString("en-AU", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

/** Addresses saved from the scanner, newest first, on every device you sign in on. */
export function Bookmarks({ bookmarks, onMakeCode, onDelete, onScan }: Props) {
  const [query, setQuery] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const shown = useMemo(() => filterCodes(bookmarks, query), [bookmarks, query]);

  return (
    <Stack gap="sm" component="section" aria-labelledby="bookmarks-title">
      <Group justify="space-between">
        <Title order={2} size="h3" id="bookmarks-title">
          Bookmarks
        </Title>
        {bookmarks.length > 0 && (
          <Text size="sm" c="dimmed">
            {bookmarks.length}
          </Text>
        )}
      </Group>
      {bookmarks.length === 0 ? (
        <Text size="sm" c="dimmed">
          Scan a code and press Bookmark to keep its address here. It shows up on every device you sign in on, so you can scan on your phone and open it on
          your computer.{" "}
          <Button variant="subtle" size="compact-sm" onClick={onScan}>
            Scan a code
          </Button>
        </Text>
      ) : (
        <>
          {bookmarks.length > 5 && (
            <TextInput aria-label="Filter bookmarks" placeholder="Filter bookmarks" leftSection={<IconSearch size={16} />} value={query} onChange={(e) => setQuery(e.currentTarget.value)} />
          )}
          {shown.map((b) => (
            <Card key={b.id} withBorder padding="sm" className="bookmark">
              <Stack gap={4}>
                <Group justify="space-between" wrap="nowrap" gap="xs">
                  <Text fw={600} truncate>
                    {b.label}
                  </Text>
                  <Text size="xs" c="dimmed" style={{ flex: "none" }}>
                    {when(b.createdAt)}
                  </Text>
                </Group>
                <Address url={b.url} />
                <Group gap="xs" mt={4}>
                  <Button component="a" href={b.url} target="_blank" rel="noopener noreferrer" size="xs" leftSection={<IconExternalLink size={16} />}>
                    Open
                  </Button>
                  <ActionIcon
                    variant="default"
                    size="lg"
                    aria-label={`Copy address of ${b.label}`}
                    onClick={() =>
                      void navigator.clipboard.writeText(b.url).then(
                        () => setNote(`Copied the address of ${b.label}.`),
                        () => setNote("Copying didn't work here."),
                      )
                    }
                  >
                    <IconCopy size={18} />
                  </ActionIcon>
                  <ActionIcon variant="default" size="lg" aria-label={`Make a code for ${b.label}`} onClick={() => onMakeCode(b.url)}>
                    <IconQrcode size={18} />
                  </ActionIcon>
                  <ActionIcon
                    variant="default"
                    size="lg"
                    color="red"
                    aria-label={`Delete bookmark ${b.label}`}
                    onClick={() => void onDelete(b.id).catch((e) => setNote(e instanceof Error ? e.message : "The bookmark wasn't deleted."))}
                  >
                    <IconTrash size={18} />
                  </ActionIcon>
                </Group>
              </Stack>
            </Card>
          ))}
          {query && shown.length === 0 && (
            <Text size="sm" c="dimmed">
              No bookmarks match.
            </Text>
          )}
        </>
      )}
      {note && (
        <Text size="sm" c="dimmed" role="status">
          {note}
        </Text>
      )}
    </Stack>
  );
}
