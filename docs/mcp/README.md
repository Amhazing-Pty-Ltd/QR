# Building an MCP server for Claude Code: the QR walkthrough

QR has an MCP server with one tool, `make_qr_code`. Ask Claude Code for a QR
code and it calls the tool, gets the code back as an image it can see and as
SVG text, and saves the file for you. This page is how we built it, how we
proved it works with Claude Code, and how we secured it, written so you can
do the same for your own app.

## What MCP is, briefly

The Model Context Protocol is how an AI client such as Claude Code finds and
calls tools that live outside it. The client sends JSON-RPC 2.0 messages and the
server answers. A server says what tools it has (`tools/list`), and the
client calls one by name with arguments (`tools/call`). The spec is at
<https://modelcontextprotocol.io>.

A remote server talks over HTTP ("Streamable HTTP"). In its simplest form,
which is all a tool like ours needs, every message is one `POST` of a JSON
object, and every answer is plain JSON. There is no event stream and no
session to keep.

## Start small: phase 1

We split the work in two.

1. **Phase 1 (this page): a tool that needs no account.** Give it an
   address, get a code. It stores nothing and never knows who is calling.
2. **Phase 2 (later): tools on your own account**, such as "save this code"
   or "list my shared codes". That needs sign-in through OAuth, which is a
   bigger job with its own threat model.

Phase 1 is the right place to learn. It exercises the whole loop (protocol,
Claude Code set-up, testing, security) without putting anyone's data behind
it.

## Use it from Claude Code

Add the server once:

```bash
claude mcp add --transport http qr https://qr.amhazing.com/mcp
claude mcp list          # should say: qr: https://qr.amhazing.com/mcp (HTTP) - √ Connected
```

Then ask for a code in plain words:

> Make a QR code for example.com/menu with high error correction and save
> it as menu-qr.svg.

Claude Code asks before it calls a tool for the first time. Inside a session,
`/mcp` shows the server and its tool. To allow the tool without a prompt in a
headless run, name it: `--allowedTools "mcp__qr__make_qr_code"`.

To give everyone who opens a project the same server, commit a `.mcp.json`
at the project root. Claude Code asks each person to approve it the first
time:

```json
{
  "mcpServers": {
    "qr": { "type": "http", "url": "https://qr.amhazing.com/mcp" }
  }
}
```

## Try it by hand

Three requests show the whole protocol. MCP clients send no `Origin`
header; neither does curl.

```bash
URL=https://qr.amhazing.com/mcp
H='content-type: application/json'

# 1. Say hello: the server answers with its name, protocol version and capabilities.
curl -s $URL -H "$H" -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"curl","version":"1"}}}'

# 2. What tools are there?
curl -s $URL -H "$H" -d '{"jsonrpc":"2.0","id":2,"method":"tools/list"}'

# 3. Call one.
curl -s $URL -H "$H" -d '{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"make_qr_code","arguments":{"url":"example.com/menu"}}}'
```

The MCP Inspector (`npx @modelcontextprotocol/inspector`) gives you the same
three steps in a browser, if you'd rather click.

## How it's built

| File | What it does |
|---|---|
| [`worker/mcp.ts`](../../worker/mcp.ts) | The server: the tool's definition, the JSON-RPC handling, the HTTP rules |
| [`worker/png.ts`](../../worker/png.ts) | Draws the code as a PNG inside the Worker, which has no canvas |
| [`shared/qr-core.ts`](../../shared/qr-core.ts) | The QR maths, shared by the app in the browser and the Worker |
| [`worker/index.ts`](../../worker/index.ts) | Routes `POST /mcp` to the server, with a rate limit |
| [`tests/mcp.test.ts`](../../tests/mcp.test.ts) | Unit tests: the protocol, and that the PNG really scans |

The decisions, and why:

- **No SDK.** The official TypeScript SDK is the usual choice, and the right
  one for a server with streaming or sessions. Ours is a single tool, and
  the protocol it needs fits in about 150 lines with no dependencies. That
  makes it a good teaching copy: everything on the wire is in one file you
  can read. It also keeps the attack surface to code we wrote and test.
- **Plain JSON answers, no sessions.** The transport allows either JSON or
  an event stream for each answer. A tool that answers at once has no use
  for a stream, and a server with no state has no use for a session id.
  `GET` and `DELETE` answer 405, which tells clients exactly that.
- **Same Worker, separate path.** `/mcp` lives beside the app's `/api`, so it
  reuses the validation and the QR code, but it never reads the session
  cookie. The signed-in middleware doesn't run on it at all.
- **Two outputs: a PNG and SVG text.** Claude can *see* an image result, which
  lets it check the code looks right, but it can't save image bytes to a
  file. It *can* write text, so the SVG comes back as text and Claude Code
  saves that. The tool's description says so, and Claude uses it that way.
- **A PNG without a canvas.** A Worker has no drawing surface, so
  `worker/png.ts` writes the file directly: a 1-bit, two-colour image, rows
  compressed with the runtime's own `CompressionStream("deflate")` (which is
  the zlib format PNG wants), and a CRC on each chunk. About 80 lines.
- **No centre logo through MCP.** The bulb is an SVG drawing, and putting it
  into a PNG without a canvas is more than phase 1 needs.
- **Bad input is a tool error, not a protocol error.** A `javascript:`
  address comes back as a normal result with `isError: true` and a sentence
  saying why, so the model can read it and try again. Protocol errors (an
  unknown method or tool, bad JSON) are JSON-RPC errors.
- **Annotations tell the client what it's dealing with.** The tool is marked
  read-only, idempotent and closed-world, so a client can treat it as safe
  to retry and not as something that changes anything.
- **Version negotiation.** The client proposes a protocol version. We accept
  any we know, and otherwise answer with our newest. We only use features
  common to all of them.

## Securing it

An MCP tool anyone can call without an account is a public API, and an AI
calls it with arguments a person (or a web page the person opened) may have
written. The threat is T20 in the [threat model](../security/threat-model.md).
The controls:

| Control | Why |
|---|---|
| Never reads the session cookie, and stores nothing | The tool can't reach anyone's account, even if a signed-in browser calls it |
| A request with a foreign `Origin` is refused | DNS rebinding: a web page must not be able to drive the server. MCP clients send no Origin, and browsers always do |
| The same URL and colour validation as the app | No `javascript:` or `data:` codes, no `user@host` disguise, colours that can only be `#rrggbb` |
| One message per request, 16 KB cap, JSON only | Batches were removed from MCP in 2025-06-18, and nothing legitimate is bigger |
| 120 calls a minute per address | It's public, so make it slow to abuse |
| Only `tools/list`, `tools/call`, `initialize` and `ping` exist | No resources or prompts to probe |

Each control has a check in the security suite (block T20), and three were
proven by breaking them: removing the Origin check, skipping URL validation
and removing the rate limit each made the suite fail.

## How we proved it works with Claude Code

1. **Unit tests** (`npm test`): the PNG is unpacked with Node's own zlib and
   decoded with jsQR, so we know it scans and is the size asked for. Bad
   input comes back as tool errors.
2. **The security suite** (`npm run test:security`, T20): the same over real
   HTTP against a running copy, including a check that a session cookie
   changes nothing and no database row is written.
3. **Claude Code itself.** Against a local copy:

   ```bash
   claude mcp add --transport http --scope local qr-local http://localhost:8787/mcp
   claude mcp list    # qr-local: http://localhost:8787/mcp (HTTP) - √ Connected
   claude -p "Use the qr-local MCP server to make a QR code for example.com/menu with error correction H, and save the SVG to menu-qr.svg in this folder. Then say in one line what address the code opens." \
     --allowedTools "mcp__qr-local__make_qr_code" "Write"
   ```

   Claude called the tool, saved `menu-qr.svg` and said the code opens
   `https://example.com/menu`, noting that the tool had added `https://`. It
   also said it couldn't check the file scans, because the decode command it
   wanted to run wasn't in `--allowedTools`. That is the permission model
   working as intended. We scanned its file separately, and it decodes to
   `https://example.com/menu`.

## Build your own: the checklist

1. Write the tool's definition first: a name, a description that tells the
   model when to use it and what comes back, a JSON Schema for the input,
   and annotations.
2. Decide what the tool can reach. Start with nothing private.
3. Handle `initialize`, `tools/list`, `tools/call` and `ping`. Answer
   notifications with 202 and no body, and refuse everything else.
4. Validate arguments with the same code your app uses. Return bad input as
   `isError: true` with a sentence the model can act on.
5. Refuse foreign Origins, cap the body, rate-limit, and never read a
   session on a public tool.
6. Test the output for what it is meant to be (we scan the code), not just
   that a response came back.
7. Connect Claude Code, run `claude mcp list`, then run a real prompt and
   check what it produced.

## Phase 2, when we get there

The draft design is in [phase-2-design.md](phase-2-design.md).

Tools on your own account (save a code, list or share codes) need Claude to
act as you. MCP does that with OAuth: the server publishes its authorisation
metadata, Claude Code opens a browser for you to sign in with Google and
approve, and every later call carries a token scoped to your account. That
brings consent screens, token storage, per-tool scopes and a fresh set of
threats, so it gets its own design and its own suite block before any code.
