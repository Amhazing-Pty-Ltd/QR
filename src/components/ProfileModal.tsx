import { Alert, Button, Divider, Group, Modal, Select, Stack, Text, TextInput } from "@mantine/core";
import { IconDownload, IconTrash } from "@tabler/icons-react";
import { useEffect, useState } from "react";
import { MAX_NAME_LENGTH } from "../../shared/limits";
import type { MePayload, QrStyle, SavedCode } from "../../shared/types";

interface Props {
  opened: boolean;
  onClose: () => void;
  me: MePayload;
  codes: SavedCode[];
  currentStyle: QrStyle;
  onSave: (patch: { displayName?: string; defaultCodeId?: string | null; style?: QrStyle }) => Promise<void>;
  onDeleteAccount: () => Promise<void>;
}

export function ProfileModal({ opened, onClose, me, codes, currentStyle, onSave, onDeleteAccount }: Props) {
  const [name, setName] = useState(me.profile.displayName);
  const [defaultId, setDefaultId] = useState<string | null>(me.profile.defaultCodeId);
  const [confirm, setConfirm] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  // Reset the form when the modal OPENS only. Keying this on `me` as well
  // wiped the "saved" message the moment a save refreshed the profile.
  useEffect(() => {
    if (!opened) return;
    setName(me.profile.displayName);
    setDefaultId(me.profile.defaultCodeId);
    setConfirm("");
    setMsg(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opened]);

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

  return (
    <Modal opened={opened} onClose={onClose} title="Your profile" size="lg">
      <Stack>
        <Text size="sm" c="dimmed">
          Signed in as {me.user.email}
        </Text>
        <TextInput label="Display name" description="Shown only to you, in the greeting." value={name} onChange={(e) => setName(e.currentTarget.value)} maxLength={MAX_NAME_LENGTH} />
        <Select
          label="Default code"
          description="Shown when you open the app."
          placeholder="None"
          clearable
          data={codes.map((c) => ({ value: c.id, label: c.label }))}
          value={defaultId}
          onChange={setDefaultId}
        />
        <Group>
          <Button loading={busy === "save"} onClick={() => run("save", () => onSave({ displayName: name, defaultCodeId: defaultId }), "Profile saved.")}>
            Save profile
          </Button>
          <Button variant="default" loading={busy === "style"} onClick={() => run("style", () => onSave({ style: currentStyle }), "Your current colours and settings are now your default style.")}>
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
        <Button component="a" href="/api/me/export" variant="default" leftSection={<IconDownload size={18} />} w="fit-content">
          Download my data
        </Button>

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
