import { Alert, Button, Divider, FileButton, Group, Modal, Select, Stack, Switch, Text, TextInput } from "@mantine/core";
import { IconDownload, IconTrash, IconUpload } from "@tabler/icons-react";
import { useEffect, useState } from "react";
import { MAX_IMPORT_BYTES, MAX_NAME_LENGTH } from "../../shared/limits";
import type { ImportResult, MePayload, Profile, SavedCode, QrStyle } from "../../shared/types";
import { cleanHandle } from "../../shared/validate";

interface Props {
  opened: boolean;
  onClose: () => void;
  me: MePayload;
  codes: SavedCode[];
  currentStyle: QrStyle;
  onSave: (patch: Partial<Profile>) => Promise<void>;
  onDeleteAccount: () => Promise<void>;
  /** Restore from a file made by "Download my data". */
  onImport: (data: unknown) => Promise<ImportResult>;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** One plain sentence about what a restore did. */
export function importSummary(r: ImportResult): string {
  const parts = [r.added ? `Added ${plural(r.added, "code", "codes")}.` : "No new codes to add."];
  if (r.duplicates) parts.push(`${plural(r.duplicates, "was", "were")} already here.`);
  if (r.invalid) parts.push(`Skipped ${plural(r.invalid, "entry that isn't", "entries that aren't")} a valid web address.`);
  if (r.overLimit) parts.push(`Skipped ${r.overLimit} over the limit of codes you can keep.`);
  if (r.bookmarksAdded) parts.push(`Added ${plural(r.bookmarksAdded, "bookmark", "bookmarks")}.`);
  return parts.join(" ");
}

export function ProfileModal({ opened, onClose, me, codes, currentStyle, onSave, onDeleteAccount, onImport }: Props) {
  const [name, setName] = useState(me.profile.displayName);
  const [defaultId, setDefaultId] = useState<string | null>(me.profile.defaultCodeId);
  const [handle, setHandle] = useState(me.profile.handle ?? "");
  const [shareByDefault, setShareByDefault] = useState(me.profile.shareByDefault);
  const [confirm, setConfirm] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [importMsg, setImportMsg] = useState<{ ok: boolean; text: string } | null>(null);

  // Reset the form when the modal OPENS only. Keying this on `me` as well
  // wiped the "saved" message the moment a save refreshed the profile.
  useEffect(() => {
    if (!opened) return;
    setName(me.profile.displayName);
    setDefaultId(me.profile.defaultCodeId);
    setHandle(me.profile.handle ?? "");
    setShareByDefault(me.profile.shareByDefault);
    setConfirm("");
    setMsg(null);
    setImportMsg(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opened]);

  const restore = async (file: File) => {
    setBusy("import");
    setImportMsg(null);
    try {
      if (file.size > MAX_IMPORT_BYTES) throw new Error("That file is too large to be a QR data download.");
      let data: unknown;
      try {
        data = JSON.parse(await file.text());
      } catch {
        throw new Error("That file isn't a QR data download.");
      }
      const r = await onImport(data);
      setName(r.profile.displayName);
      setDefaultId(r.profile.defaultCodeId);
      setImportMsg({ ok: true, text: importSummary(r) });
    } catch (e) {
      setImportMsg({ ok: false, text: e instanceof Error ? e.message : "The restore didn't work." });
    } finally {
      setBusy(null);
    }
  };

  const run = async (key: string, fn: () => Promise<void>, ok: string) => {
    setBusy(key);
    setMsg(null);
    try {
      await fn();
      setMsg({ ok: true, text: ok });
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : "That didn't work." });
    } finally {
      setBusy(null);
    }
  };

  const host = window.location.host;
  const handleCheck = handle.trim() ? cleanHandle(handle) : null;
  const newHandle = handleCheck?.ok ? handleCheck.value : null;
  const sharedCount = codes.filter((c) => c.share).length;
  const handleChanging = (handle.trim() ? newHandle : null) !== me.profile.handle;
  const save = () =>
    run(
      "save",
      async () => {
        if (handleCheck && !handleCheck.ok) throw new Error(handleCheck.error);
        await onSave({ displayName: name, defaultCodeId: defaultId, handle: newHandle, shareByDefault: newHandle ? shareByDefault : false });
        setHandle(newHandle ?? "");
      },
      "Profile saved.",
    );

  return (
    <Modal opened={opened} onClose={onClose} title="Your profile" size="lg">
      <Stack>
        <Text size="sm" c="dimmed">
          Signed in as {me.user.email}
        </Text>
        <TextInput label="Display name" description="Shown in your greeting, and on a shared code only if you tick “show my display name” for it." value={name} onChange={(e) => setName(e.currentTarget.value)} maxLength={MAX_NAME_LENGTH} />
        <Select
          label="Default code"
          description="Shown when you open the app."
          placeholder="None"
          clearable
          data={codes.map((c) => ({ value: c.id, label: c.label }))}
          value={defaultId}
          onChange={setDefaultId}
        />
        <TextInput
          label="Public handle"
          description={`Your shared codes live at ${host}/@${newHandle ?? "handle"}. Anyone can see it, so pick something you're happy to be public.`}
          leftSection={<Text size="sm" c="dimmed" aria-hidden>@</Text>}
          value={handle}
          onChange={(e) => setHandle(e.currentTarget.value)}
          error={handleCheck && !handleCheck.ok ? handleCheck.error : undefined}
          maxLength={31}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
        />
        {handleChanging && sharedCount > 0 && (
          <Alert color="orange" variant="light" role="status">
            {handle.trim()
              ? `Changing your handle breaks the links you've sent for your ${sharedCount === 1 ? "shared code" : `${sharedCount} shared codes`}. Their new addresses use the new handle.`
              : `Clearing your handle takes your ${sharedCount === 1 ? "shared code" : `${sharedCount} shared codes`} offline until you choose one again.`}
          </Alert>
        )}
        <Switch
          label="Share new codes by default"
          description={
            newHandle
              ? `Off: new codes stay private until you share them. On: each code you save is public straight away at ${host}/@${newHandle}/…`
              : "Needs a public handle. Off: new codes stay private until you share them."
          }
          checked={!!newHandle && shareByDefault}
          disabled={!newHandle}
          onChange={(e) => setShareByDefault(e.currentTarget.checked)}
        />
        <Group>
          <Button loading={busy === "save"} onClick={() => void save()}>
            Save profile
          </Button>
          <Button variant="default" loading={busy === "style"} onClick={() => run("style", () => onSave({ style: currentStyle }), "Your current colours, bulb setting and PNG size are now your default.")}>
            Use current style as default
          </Button>
        </Group>
        {msg && (
          <Alert color={msg.ok ? "teal" : "red"} variant="light" role={msg.ok ? "status" : "alert"}>
            {msg.text}
          </Alert>
        )}

        <Divider label="Your data" labelPosition="left" />
        <Text size="sm">Download everything we hold about you: your name, email, profile and saved codes.</Text>
        <Group gap="xs">
          <Button component="a" href="/api/me/export" variant="default" leftSection={<IconDownload size={18} />}>
            Download my data
          </Button>
          <FileButton accept="application/json,.json" onChange={(f) => f && void restore(f)}>
            {(props) => (
              <Button {...props} variant="default" leftSection={<IconUpload size={18} />} loading={busy === "import"}>
                Restore from a download
              </Button>
            )}
          </FileButton>
        </Group>
        <Text size="xs" c="dimmed">
          Restoring adds the file's codes to this account and takes its display name and style. Nothing here is deleted, codes you already have are
          skipped, and nothing is shared: switch sharing on again for the codes you want public.
        </Text>
        {importMsg && (
          <Alert color={importMsg.ok ? "teal" : "red"} variant="light" role={importMsg.ok ? "status" : "alert"}>
            {importMsg.text}
          </Alert>
        )}

        <Divider label="Delete account" labelPosition="left" color="red" />
        <Text size="sm">
          This deletes your account, profile and every saved code straight away. It can't be undone. Codes you've printed keep working, because each one
          holds its address directly.
        </Text>
        <Group align="flex-end">
          <TextInput label="Type DELETE to confirm" value={confirm} onChange={(e) => setConfirm(e.currentTarget.value)} autoComplete="off" />
          <Button color="red" leftSection={<IconTrash size={18} />} disabled={confirm !== "DELETE"} loading={busy === "delete"} onClick={() => run("delete", onDeleteAccount, "Account deleted.")}>
            Delete my account
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}
