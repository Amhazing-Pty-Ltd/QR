import { ActionIcon, Alert, Anchor, Badge, Button, Card, Checkbox, Group, Modal, Stack, Text, TextInput, Title } from "@mantine/core";
import { IconCheck, IconCopy, IconLink, IconPencil, IconQrcode, IconSearch, IconShare, IconStar, IconStarFilled, IconTrash, IconX } from "@tabler/icons-react";
import { useEffect, useMemo, useRef, useState } from "react";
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
  /** The owner's chosen display name ("" if none): the only name a shared page can show. */
  displayName: string;
  onShare: (id: string, showName: boolean) => Promise<SavedCode>;
  onUnshare: (id: string) => Promise<SavedCode>;
}

/** Every word of the query must appear in the label or the address, any case, any order. */
export function filterCodes(codes: SavedCode[], query: string): SavedCode[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return codes;
  return codes.filter((c) => {
    const hay = `${c.label} ${c.url}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}

export const shareLink = (slug: string) => `${window.location.origin}/s/${slug}`;

function Thumb({ url, style }: { url: string; style: QrStyle }) {
  try {
    return <QrPreview matrix={makeMatrix(url, style)} style={style} label="" className="qr-thumb" />;
  } catch {
    return <IconQrcode size={64} aria-hidden />;
  }
}

export function SavedCodes({ codes, defaultId, style, onShow, onDefault, onEdit, onDelete, displayName, onShare, onUnshare }: Props) {
  const [editing, setEditing] = useState<SavedCode | null>(null);
  const [deleting, setDeleting] = useState<SavedCode | null>(null);
  const [sharingId, setSharingId] = useState<string | null>(null);
  const sharing = codes.find((c) => c.id === sharingId) ?? null;
  const [query, setQuery] = useState("");
  const shown = useMemo(() => filterCodes(codes, query), [codes, query]);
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
      {codes.length > 0 && (
        <Stack gap={4} mb="sm">
          <TextInput
            type="search"
            aria-label="Filter your codes"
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
            {query.trim() ? `${shown.length} of ${codes.length} shown` : ""}
          </Text>
        </Stack>
      )}
      {codes.length === 0 ? (
        <Text c="dimmed">Nothing saved yet. Make a code above and press Save.</Text>
      ) : shown.length === 0 ? (
        <Text c="dimmed">No codes match “{query.trim()}”.</Text>
      ) : (
        <Stack gap="sm">
          {shown.map((c) => {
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
                    {c.share && (
                      <Badge size="sm" variant="outline" color="gray" leftSection={<IconLink size={12} aria-hidden />}>
                        Shared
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
                    <ActionIcon
                      variant="subtle"
                      aria-label={`Share ${c.label}`}
                      onClick={() => {
                        setSharingId(c.id);
                        setError(null);
                      }}
                    >
                      <IconShare size={18} />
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
      {error && !editing && !deleting && !sharing && (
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

      <ShareModal
        code={sharing}
        displayName={displayName}
        onClose={() => {
          setSharingId(null);
          setError(null);
        }}
        onShare={onShare}
        onUnshare={onUnshare}
      />
    </Card>
  );
}

function ShareModal({
  code,
  displayName,
  onClose,
  onShare,
  onUnshare,
}: {
  code: SavedCode | null;
  displayName: string;
  onClose: () => void;
  onShare: Props["onShare"];
  onUnshare: Props["onUnshare"];
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  const [nameBeforeLink, setNameBeforeLink] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const opened = !!code;
  // Reset on open only (keying on the code too would wipe messages after each save).
  useEffect(() => {
    if (opened) {
      setError(null);
      setStatus("");
      setNameBeforeLink(false);
    }
  }, [opened]);

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : "That didn't work.");
    } finally {
      setBusy(false);
    }
  };

  // One live region for sighted and screen reader users; cleared after a moment.
  const announce = (msg: string) => {
    clearTimeout(timer.current);
    setStatus("");
    requestAnimationFrame(() => setStatus(msg));
    timer.current = setTimeout(() => setStatus(""), 2500);
  };

  const link = code?.share ? shareLink(code.share.slug) : "";
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      announce("Link copied");
    } catch {
      announce("Copy failed. Select the link and copy it yourself.");
    }
  };
  const canWebShare = typeof navigator !== "undefined" && "share" in navigator;
  const webShare = async () => {
    try {
      await navigator.share({ title: code?.label, url: link });
    } catch (e) {
      if (!(e instanceof DOMException && e.name === "AbortError")) announce("Couldn't open the share sheet.");
    }
  };
  const noName = !displayName.trim();

  return (
    <Modal opened={opened} onClose={onClose} title={code ? `Share “${code.label}”` : "Share"}>
      {code && (
        <Stack>
          {code.share ? (
            <>
              <TextInput label="Link" value={link} readOnly onFocus={(e) => e.currentTarget.select()} spellCheck={false} />
              <Group gap="xs">
                <Button leftSection={status === "Link copied" ? <IconCheck size={16} /> : <IconCopy size={16} />} onClick={() => void copy()}>
                  Copy link
                </Button>
                {canWebShare && (
                  <Button variant="default" leftSection={<IconShare size={16} />} onClick={() => void webShare()}>
                    Share…
                  </Button>
                )}
              </Group>
              <Text size="sm" role="status" mih={20}>
                {status}
              </Text>
            </>
          ) : (
            <Text>
              Make a link that shows this code and the address it opens. Anyone with the link can see them, without signing in. Nothing else in your
              account is visible.
            </Text>
          )}
          <Checkbox
            label={noName ? "Show my display name (set one under Profile and data first)" : `Show my display name, “${displayName.trim()}”`}
            description="Your Google name and email are never shown."
            checked={code.share ? code.share.showName : nameBeforeLink}
            disabled={noName || busy}
            onChange={(e) => {
              const v = e.currentTarget.checked;
              if (code.share) void run(() => onShare(code.id, v));
              else setNameBeforeLink(v);
            }}
          />
          {code.share && (
            <Alert variant="light" color="gray">
              Anyone you send it to can pass it on. Stop sharing and the link stops working straight away. Codes already printed or downloaded keep
              working, because they hold the address itself.
            </Alert>
          )}
          {error && (
            <Text c="red" size="sm" role="alert">
              {error}
            </Text>
          )}
          <Group justify="flex-end">
            {code.share ? (
              <Button color="red" variant="light" loading={busy} onClick={() => void run(() => onUnshare(code.id))}>
                Stop sharing
              </Button>
            ) : (
              <Button loading={busy} leftSection={<IconLink size={16} />} onClick={() => void run(() => onShare(code.id, nameBeforeLink && !noName))}>
                Create link
              </Button>
            )}
            <Button variant="default" onClick={onClose}>
              Done
            </Button>
          </Group>
        </Stack>
      )}
    </Modal>
  );
}
