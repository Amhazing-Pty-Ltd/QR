import { Alert, Anchor, AppShell, Avatar, Button, Container, Group, Loader, Menu, Stack, Text, Title, UnstyledButton } from "@mantine/core";
import { IconBrandGoogle, IconLogout, IconScan, IconUser, IconUserQuestion } from "@tabler/icons-react";
import { useCallback, useEffect, useState } from "react";
import type { AuthConfig, Bookmark, MePayload, QrStyle, SavedCode } from "../shared/types";
import { DEFAULT_STYLE } from "../shared/types";
import { firstUrlIn } from "../shared/validate";
import { ApiError, client } from "./api";
import { Bookmarks } from "./components/Bookmarks";
import { Generator } from "./components/Generator";
import { GetAppModal } from "./components/GetAppModal";
import { ProfileModal } from "./components/ProfileModal";
import { ScanModal } from "./components/ScanModal";
import { SavedCodes } from "./components/SavedCodes";
import { PrivacyPage } from "./pages/Privacy";
import { ShareListPage, SharePage } from "./pages/Share";
import { loadLogo, storeLogo } from "./logo";

/**
 * /@handle (that person's shared codes) and /@handle/name (one of them). The
 * shape is checked on the server; anything odd answers "not found" there.
 */
const shareRoute = (() => {
  let path = window.location.pathname;
  if (/^\/%40/i.test(path)) {
    // Someone's browser or app encoded the "@": show the address as typed.
    path = `/@${path.slice(4)}`;
    window.history.replaceState(null, "", path + window.location.search);
  }
  const m = /^\/@([^/]+)(?:\/([^/]+))?\/?$/.exec(path);
  if (!m) return path.startsWith("/@") ? { handle: "-", name: null } : null;
  const dec = (v: string) => {
    try {
      return decodeURIComponent(v).toLowerCase();
    } catch {
      return "-";
    }
  };
  return { handle: dec(m[1]), name: m[2] ? dec(m[2]) : null };
})();

type Session = { kind: "loading" } | { kind: "signedOut" } | { kind: "signedIn"; me: MePayload };

/** ?url= / ?text= from the PWA share target or a link like /?url=https://… */
function sharedUrl(): string | null {
  const p = new URLSearchParams(window.location.search);
  return p.get("url") || firstUrlIn(p.get("text")) || null;
}

export function App() {
  const privacy = window.location.pathname === "/privacy";
  const [config, setConfig] = useState<AuthConfig>({ google: false, demo: false });
  const [session, setSession] = useState<Session>({ kind: "loading" });
  const [codes, setCodes] = useState<SavedCode[]>([]);
  const [bookmarks, setBookmarks] = useState<Bookmark[]>([]);
  const [text, setText] = useState(() => sharedUrl() ?? "");
  const [logoSrc, setLogoSrc] = useState<string | null>(() => loadLogo());
  const onLogo = (dataUrl: string | null) => {
    setLogoSrc(dataUrl);
    return storeLogo(dataUrl);
  };
  const [style, setStyle] = useState<QrStyle>(DEFAULT_STYLE);
  const [profileOpen, setProfileOpen] = useState(false);
  const [getOpen, setGetOpen] = useState(false);
  // ?scan=1 is the home-screen shortcut straight to the scanner.
  const [scanOpen, setScanOpen] = useState(() => new URLSearchParams(window.location.search).get("scan") === "1");
  const [error, setError] = useState<string | null>(new URLSearchParams(window.location.search).get("error") ? "Sign-in didn't complete. Please try again." : null);
  const [signingIn, setSigningIn] = useState(false);

  const load = useCallback(async (applyDefaults: boolean) => {
    try {
      const me = await client.me();
      const [list, marks] = await Promise.all([client.codes(), client.bookmarks()]);
      setSession({ kind: "signedIn", me });
      setCodes(list);
      setBookmarks(marks);
      if (applyDefaults) {
        setStyle(me.profile.style);
        const def = list.find((c) => c.id === me.profile.defaultCodeId);
        if (def && !sharedUrl()) setText((t) => t || def.url);
      }
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) setSession({ kind: "signedOut" });
      else {
        // Offline or the server is down: the generator still works.
        setSession({ kind: "signedOut" });
        if (!navigator.onLine) setError("You're offline. Making codes still works; saved codes need a connection.");
      }
    }
  }, []);

  useEffect(() => {
    void client.authConfig().then(setConfig).catch(() => {});
    void load(true);
    // Tidy ?error= and share-target params out of the address bar.
    if (window.location.search) window.history.replaceState(null, "", window.location.pathname);
  }, [load]);

  // Bookmarks are how an address gets from the phone to the computer, so when
  // you come back to this tab, fetch them again: the one you just scanned is there.
  const signedIn = session.kind === "signedIn";
  useEffect(() => {
    if (!signedIn) return;
    let last = Date.now();
    const onVisible = () => {
      if (document.visibilityState !== "visible" || Date.now() - last < 5000) return;
      last = Date.now();
      void client.bookmarks().then(setBookmarks, () => {});
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, [signedIn]);

  const signIn = async (how: "google" | "demo") => {
    setSigningIn(true);
    setError(null);
    try {
      if (how === "google") await client.signInGoogle();
      else {
        await client.demo();
        await load(true);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Sign-in failed.");
    } finally {
      setSigningIn(false);
    }
  };

  const signOut = async () => {
    await client.signOut().catch(() => {});
    setSession({ kind: "signedOut" });
    setCodes([]);
    setBookmarks([]);
    setStyle(DEFAULT_STYLE);
  };

  const me = session.kind === "signedIn" ? session.me : null;
  const greeting = me ? me.profile.displayName || me.user.name : "";
  const scrollTop = () => window.scrollTo({ top: 0, behavior: "smooth" });

  return (
    <AppShell header={{ height: 60 }} padding="md">
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <AppShell.Header>
        <Container size="sm" h="100%">
          <Group h="100%" justify="space-between" wrap="nowrap">
            <Anchor href="/" underline="never" c="inherit">
              <Group gap="xs" wrap="nowrap">
                {/* Brand rule: the dark-theme bulb has white linework; the "!" stays black on both. */}
                <picture>
                  <source srcSet="/bulb-dark.svg" media="(prefers-color-scheme: dark)" />
                  <img src="/bulb.svg" alt="" width={30} height={30} />
                </picture>
                <Text fw={700} size="lg">
                  QR
                </Text>
              </Group>
            </Anchor>
            {session.kind === "loading" ? (
              <Loader size="sm" aria-label="Checking sign-in" />
            ) : me ? (
              <Menu position="bottom-end" withinPortal>
                <Menu.Target>
                  <UnstyledButton aria-label="Account menu">
                    <Group gap="xs" wrap="nowrap">
                      <Avatar size="sm" radius="xl" color="dark">
                        {(greeting || "?").slice(0, 1).toUpperCase()}
                      </Avatar>
                      <Text size="sm" visibleFrom="xs" maw={180} truncate>
                        {greeting}
                      </Text>
                    </Group>
                  </UnstyledButton>
                </Menu.Target>
                <Menu.Dropdown>
                  <Menu.Item leftSection={<IconUser size={16} />} onClick={() => setProfileOpen(true)}>
                    Profile and data
                  </Menu.Item>
                  <Menu.Item leftSection={<IconLogout size={16} />} onClick={signOut}>
                    Sign out
                  </Menu.Item>
                </Menu.Dropdown>
              </Menu>
            ) : (
              <Group gap="xs" wrap="nowrap">
                {config.demo && (
                  <Button variant="default" size="xs" leftSection={<IconUserQuestion size={16} />} onClick={() => signIn("demo")} loading={signingIn}>
                    Try a demo account
                  </Button>
                )}
                {config.google && (
                  <Button size="xs" leftSection={<IconBrandGoogle size={16} />} onClick={() => signIn("google")} loading={signingIn}>
                    Sign in with Google
                  </Button>
                )}
              </Group>
            )}
          </Group>
        </Container>
      </AppShell.Header>

      <AppShell.Main id="main">
        <Container size="sm" px={0}>
          {privacy ? (
            <PrivacyPage />
          ) : shareRoute ? (
            shareRoute.name ? <SharePage handle={shareRoute.handle} name={shareRoute.name} /> : <ShareListPage handle={shareRoute.handle} />
          ) : (
            <Stack gap="md">
              <Group justify="space-between" align="flex-start" wrap="nowrap">
                {me ? (
                  <Title order={1} size="h2">
                    Hi{greeting ? `, ${greeting}` : ""}
                  </Title>
                ) : (
                  <Stack gap={4}>
                    <Title order={1} size="h2">
                      A QR code for any web page
                    </Title>
                    <Text c="dimmed">Paste an address, get a code. Scan codes too. Free, open source, and it works offline.</Text>
                  </Stack>
                )}
                <Button variant="default" leftSection={<IconScan size={18} />} onClick={() => setScanOpen(true)} style={{ flex: "none" }}>
                  Scan
                </Button>
              </Group>
              {me?.demo && (
                <Alert color="amyellow" variant="light" title="Demo account">
                  You're using a throwaway demo account. It and everything saved in it are deleted automatically within a day.
                </Alert>
              )}
              {error && (
                <Alert color="red" variant="light" withCloseButton onClose={() => setError(null)} role="alert">
                  {error}
                </Alert>
              )}
              <Generator
                text={text}
                onText={setText}
                style={style}
                onStyle={setStyle}
                onSave={
                  me
                    ? async (label, url) => {
                        const code = await client.addCode(label, url);
                        setCodes((cs) => [code, ...cs]);
                      }
                    : undefined
                }
                onSignIn={!me && (config.google || config.demo) ? () => signIn(config.google ? "google" : "demo") : undefined}
                logoSrc={logoSrc}
                onLogo={onLogo}
              />
              {me && (
                <Bookmarks
                  bookmarks={bookmarks}
                  onScan={() => setScanOpen(true)}
                  onMakeCode={(url) => {
                    setText(url);
                    scrollTop();
                  }}
                  onDelete={async (id) => {
                    await client.deleteBookmark(id);
                    setBookmarks((bs) => bs.filter((b) => b.id !== id));
                  }}
                />
              )}
              {me && (
                <SavedCodes
                  codes={codes}
                  defaultId={me.profile.defaultCodeId}
                  style={style}
                  onShow={(c) => {
                    setText(c.url);
                    scrollTop();
                  }}
                  onDefault={async (id) => {
                    const profile = await client.saveProfile({ defaultCodeId: id });
                    setSession({ kind: "signedIn", me: { ...me, profile } });
                  }}
                  onEdit={async (id, label, url) => {
                    const updated = await client.editCode(id, { label, url });
                    setCodes((cs) => cs.map((c) => (c.id === id ? updated : c)));
                  }}
                  displayName={me.profile.displayName}
                  handle={me.profile.handle}
                  logoSrc={logoSrc}
                  onOpenProfile={() => setProfileOpen(true)}
                  onShare={async (id, patch) => {
                    const updated = await client.shareCode(id, patch);
                    setCodes((cs) => cs.map((c) => (c.id === id ? updated : c)));
                    return updated;
                  }}
                  onUnshare={async (id) => {
                    const updated = await client.unshareCode(id);
                    setCodes((cs) => cs.map((c) => (c.id === id ? updated : c)));
                    return updated;
                  }}
                  onDelete={async (id) => {
                    await client.deleteCode(id);
                    setCodes((cs) => cs.filter((c) => c.id !== id));
                    if (me.profile.defaultCodeId === id) setSession({ kind: "signedIn", me: { ...me, profile: { ...me.profile, defaultCodeId: null } } });
                  }}
                />
              )}
            </Stack>
          )}

          <Stack gap={2} mt="xl" mb="md" align="center">
            <Group gap="md" justify="center">
              <Anchor component="button" type="button" size="sm" onClick={() => setGetOpen(true)}>
                Get
              </Anchor>
              <Anchor href="/privacy" size="sm">
                Privacy
              </Anchor>
              <Anchor href="https://github.com/Amhazing-Pty-Ltd/QR" size="sm">
                Source code
              </Anchor>
              <Anchor href="https://github.com/Amhazing-Pty-Ltd/QR/blob/main/SECURITY.md" size="sm">
                Security
              </Anchor>
            </Group>
            <Text size="xs" c="dimmed">
              © {new Date().getFullYear()} Amhazing Pty Ltd · GPL-3.0
            </Text>
            <Text size="xs" c="dimmed" title={__BUILD_SHA__}>
              build {__BUILD_SHA__.slice(0, 7)} · {__BUILD_DATE__}
            </Text>
          </Stack>
        </Container>
      </AppShell.Main>

      <GetAppModal opened={getOpen} onClose={() => setGetOpen(false)} />
      <ScanModal
        opened={scanOpen}
        onClose={() => setScanOpen(false)}
        onBookmark={
          me
            ? async (url, label) => {
                const b = await client.addBookmark(url, label);
                setBookmarks((bs) => [b, ...bs.filter((x) => x.id !== b.id)]);
              }
            : undefined
        }
        onMakeCode={(url) => {
          setText(url);
          scrollTop();
        }}
      />

      {me && (
        <ProfileModal
          opened={profileOpen}
          onClose={() => setProfileOpen(false)}
          me={me}
          codes={codes}
          currentStyle={style}
          onSave={async (patch) => {
            const profile = await client.saveProfile(patch);
            setSession({ kind: "signedIn", me: { ...me, profile } });
            // Clearing the handle takes shared codes offline; the list shows that.
            if (patch.handle !== undefined) setCodes(await client.codes());
          }}
          onImport={async (data) => {
            const r = await client.importData(data);
            setCodes(await client.codes());
            setBookmarks(await client.bookmarks());
            setSession({ kind: "signedIn", me: { ...me, profile: r.profile } });
            setStyle(r.profile.style);
            return r;
          }}
          onDeleteAccount={async () => {
            await client.deleteAccount();
            setProfileOpen(false);
            setSession({ kind: "signedOut" });
            setCodes([]);
            setBookmarks([]);
            setStyle(DEFAULT_STYLE);
          }}
        />
      )}
    </AppShell>
  );
}
