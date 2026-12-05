import { Anchor, List, Stack, Text, Title } from "@mantine/core";

export function PrivacyPage() {
  return (
    <Stack maw={720} gap="sm">
      <Title order={1}>Privacy</Title>
      <Text>QR is a small, open-source app made by Amhazing Pty Ltd. This page says what it keeps about you and why. Last updated 5 December 2026.</Text>

      <Title order={2} size="h3" mt="md">
        Making a code keeps nothing
      </Title>
      <Text>
        Codes are drawn in your browser. The address you type isn't sent to us unless you press Save. There are no analytics, advertising or tracking
        scripts, and fonts are served from this site rather than Google's. If you use your own logo, it stays in this browser: it is never uploaded. The MCP tool for Claude Code turns an address into a code and keeps nothing: no address, no account.
      </Text>

      <Title order={2} size="h3" mt="md">
        If you sign in
      </Title>
      <Text>Signing in with Google lets you keep codes. We then hold:</Text>
      <List spacing={4}>
        <List.Item>your name and email address, as Google gives them to us;</List.Item>
        <List.Item>a sign-in session, so you stay signed in for up to seven days;</List.Item>
        <List.Item>your profile: a display name, your default code and your preferred colours and size;</List.Item>
        <List.Item>the codes you save: a label and a web address for each;</List.Item>
        <List.Item>the bookmarks you save from the scanner: a label, a web address and when you saved it;</List.Item>
        <List.Item>if you share codes: your public handle, which codes you share, their short names, and whether each shows your display name.</List.Item>
      </List>
      <Text>
        We don't keep your Google profile photo, Google's access tokens, or the IP address and browser of each sign-in. We ask Google only for your
        name and email address, never for access to your Gmail, Drive or anything else.
      </Text>
      <Text>
        A saved web address can be private in itself (a document's sharing link, say). Treat saving one here like saving a bookmark: only save what
        you'd be happy for us to hold.
      </Text>

      <Title order={2} size="h3" mt="md">
        Scanning a code
      </Title>
      <Text>
        The scanner uses your camera only while the scan screen is open, and it reads codes on your device. No picture or video is sent to us or
        anyone else. What a code says stays on your device too, unless you press Bookmark: then its web address is saved to your account so you can
        open it on your other devices. Wi-Fi passwords and other text read from a code are never sent anywhere.
      </Text>

      <Title order={2} size="h3" mt="md">
        Sharing a code
      </Title>
      <Text>
        Nothing is shared unless you share it. To share, you choose a public handle, then switch sharing on for each code you want public (or turn
        on "share new codes by default"). A shared code is public: anyone can see it, its label and the address it opens at an address like
        qr.amhazing.com/@your-handle/menu, and your handle's page lists all your shared codes. Nothing else in your account is visible, and a handle
        with nothing shared shows nothing. Your display name appears only if you tick the box for that code. Your Google name and email address
        never do. Shared pages ask search engines not to list them. Stop sharing and the address stops working at once.
      </Text>

      <Title order={2} size="h3" mt="md">
        Where it lives and who sees it
      </Title>
      <Text>
        The data is stored with Cloudflare, which runs the app for us, in its Oceania region. Nobody else receives it. We don't sell it, share it or
        use it for anything but running your account.
      </Text>

      <Title order={2} size="h3" mt="md">
        Your choices
      </Title>
      <List spacing={4}>
        <List.Item>Download everything we hold from your profile at any time, and restore your codes, bookmarks and settings from that download later.</List.Item>
        <List.Item>Delete your account from your profile. Everything goes straight away, including every saved code and bookmark.</List.Item>
        <List.Item>Demo accounts on our test site are deleted automatically within a day.</List.Item>
      </List>

      <Title order={2} size="h3" mt="md">
        Contact
      </Title>
      <Text>
        Questions about your data: <Anchor href="https://amhazing.com/contact/">amhazing.com/contact</Anchor>. Security problems:{" "}
        <Anchor href="https://github.com/Amhazing-Pty-Ltd/QR/security/advisories/new">report them privately on GitHub</Anchor>.
      </Text>
    </Stack>
  );
}
