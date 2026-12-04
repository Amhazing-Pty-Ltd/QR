import { ActionIcon, Anchor, Badge, Button, Card, Group, Modal, Stack, Text, TextInput, Title } from "@mantine/core";
import { IconPencil, IconQrcode, IconStar, IconStarFilled, IconTrash } from "@tabler/icons-react";
import { useState } from "react";
import { MAX_CODES_PER_USER, MAX_LABEL_LENGTH } from "../../shared/limits";
import type { QrStyle, SavedCode } from "../../shared/types";
import { makeMatrix } from "../qr";
import { QrPreview } from "./QrPreview";

interface Props {
  codes: SavedCode[];
  defaultId: string | null;
  style: QrStyle;
  onShow: (code: SavedCode) => void;
  onDefault: (id: string | null) => Promise<void>;
  onEdit: (id: string, label: string, url: string) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}

function Thumb({ url, style }: { url: string; style: QrStyle }) {
  try {
    return <QrPreview matrix={makeMatrix(url, style)} style={style} label="" className="qr-thumb" />;
  } catch {
    return <IconQrcode size={64} aria-hidden />;
  }
}

export function SavedCodes({ codes, defaultId, style, onShow, onDefault, onEdit, onDelete }: Props) {
  const [editing, setEditing] = useState<SavedCode | null>(null);
  const [deleting, setDeleting] = useState<SavedCode | null>(null);
  const [label, setLabel] = useState("");
  const [url, setUrl] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const act = async (fn: () => Promise<void>, after: () => void) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      after();
    } catch (e) {
      setError(e instanceof Error ? e.message : "That didn't work.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card withBorder padding="lg" component="section" aria-labelledby="saved-heading">
      <Group justify="space-between" mb="sm">
        <Title order={2} size="h3" id="saved-heading">
          Your codes
        </Title>
        <Text size="sm" c="dimmed">
          {codes.length} of {MAX_CODES_PER_USER}
        </Text>
      </Group>
      {codes.length === 0 ? (
        <Text c="dimmed">Nothing saved yet. Make a code above and press Save.</Text>
      ) : (
        <Stack gap="sm">
          {codes.map((c) => {
            const isDefault = c.id === defaultId;
            return (
              <Group key={c.id} wrap="nowrap" gap="sm" align="flex-start">
                <Thumb url={c.url} style={style} />
                <Stack gap={2} style={{ flex: 1, minWidth: 0 }}>
                  <Group gap={6}>
                    <Text fw={700}>{c.label}</Text>
                    {isDefault && (
                      <Badge size="sm" color="amyellow" c="black">
                        Default
                      </Badge>
                    )}
                  </Group>
                  {/* Only http(s) URLs are ever stored (server-validated), so this link can't run script. */}
                  <Anchor href={c.url} target="_blank" rel="noopener noreferrer" size="sm" className="break-all">
                    {c.url}
                  </Anchor>
                  <Group gap={4} mt={4}>
                    <Button size="compact-sm" variant="default" onClick={() => onShow(c)} aria-label={`Show code for ${c.label}`}>
                      Show
                    </Button>
                    <ActionIcon
                      variant="subtle"
                      aria-label={isDefault ? `Stop using ${c.label} as default` : `Make ${c.label} my default`}
                      onClick={() => void act(() => onDefault(isDefault ? null : c.id), () => {})}
                    >
                      {isDefault ? <IconStarFilled size={18} /> : <IconStar size={18} />}
                    </ActionIcon>
                    <ActionIcon
                      variant="subtle"
                      aria-label={`Edit ${c.label}`}
                      onClick={() => {
                        setEditing(c);
                        setLabel(c.label);
                        setUrl(c.url);
                        setError(null);
                      }}
                    >
                      <IconPencil size={18} />
                    </ActionIcon>
                    <ActionIcon variant="subtle" color="red" aria-label={`Delete ${c.label}`} onClick={() => setDeleting(c)}>
                      <IconTrash size={18} />
                    </ActionIcon>
                  </Group>
                </Stack>
              </Group>
            );
          })}
        </Stack>
      )}
      {error && !editing && !deleting && (
        <Text c="red" size="sm" mt="sm" role="alert">
          {error}
        </Text>
      )}

      <Modal opened={!!editing} onClose={() => { setEditing(null); setError(null); }} title="Edit code">
        <Stack>
          <TextInput label="Label" value={label} onChange={(e) => setLabel(e.currentTarget.value)} maxLength={MAX_LABEL_LENGTH} />
          <TextInput label="Web address" value={url} onChange={(e) => setUrl(e.currentTarget.value)} inputMode="url" spellCheck={false} />
          {error && (
            <Text c="red" size="sm" role="alert">
              {error}
            </Text>
          )}
          <Group justify="flex-end">
            <Button variant="default" onClick={() => { setEditing(null); setError(null); }}>
              Cancel
            </Button>
            <Button loading={busy} onClick={() => editing && void act(() => onEdit(editing.id, label, url), () => setEditing(null))}>
              Save changes
            </Button>
          </Group>
        </Stack>
      </Modal>

      <Modal opened={!!deleting} onClose={() => { setDeleting(null); setError(null); }} title="Delete this code?">
        <Stack>
          <Text>
            “{deleting?.label}” will be removed from your codes. Printed copies keep working: the code holds the address itself, not a link through
            us.
          </Text>
          {error && (
            <Text c="red" size="sm" role="alert">
              {error}
            </Text>
          )}
          <Group justify="flex-end">
            <Button variant="default" onClick={() => setDeleting(null)}>
              Cancel
            </Button>
            <Button color="red" loading={busy} onClick={() => deleting && void act(() => onDelete(deleting.id), () => setDeleting(null))}>
              Delete
            </Button>
          </Group>
        </Stack>
      </Modal>
    </Card>
  );
}
