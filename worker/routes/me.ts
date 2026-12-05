import { Hono } from "hono";
import { DEMO_EMAIL_DOMAIN, MAX_BOOKMARKS_PER_USER, MAX_CODES_PER_USER, MAX_IMPORT_BYTES } from "../../shared/limits";
import type { ImportResult, MePayload } from "../../shared/types";
import { cleanDisplayName, cleanHandle, cleanLabel, normaliseUrl, parseStyle } from "../../shared/validate";
import { getCode, isUniqueClash, listCodes, loadProfile, saveProfile } from "../data";
import type { Env } from "../env";
import { HttpError, newId, now, rateLimit, readJson, type Vars } from "../lib";
import { listBookmarks } from "./bookmarks";

export const me = new Hono<{ Bindings: Env; Variables: Vars }>();

me.get("/", async (c) => {
  const user = c.get("user");
  const payload: MePayload = {
    user: { name: user.name, email: user.email },
    profile: await loadProfile(c.env.DB, user.id),
    demo: user.email.endsWith(`@${DEMO_EMAIL_DOMAIN}`),
  };
  return c.json(payload);
});

me.put("/profile", async (c) => {
  const userId = c.get("userId");
  await rateLimit(c.env.RL_WRITE, `user:${userId}`);
  const body = await readJson(c);
  const current = await loadProfile(c.env.DB, userId);

  const name = body.displayName === undefined ? { ok: true as const, value: current.displayName } : cleanDisplayName(body.displayName);
  if (!name.ok) throw new HttpError(400, name.error);
  const style = body.style === undefined ? { ok: true as const, value: current.style } : parseStyle(body.style);
  if (!style.ok) throw new HttpError(400, style.error);

  let defaultCodeId = current.defaultCodeId;
  if (body.defaultCodeId !== undefined) {
    if (body.defaultCodeId === null) defaultCodeId = null;
    else if (typeof body.defaultCodeId !== "string") throw new HttpError(400, "Pick one of your saved codes.");
    // The default must be one of THIS user's codes: someone else's id is a 404, as if it didn't exist.
    else if (!(await getCode(c.env.DB, userId, body.defaultCodeId))) throw new HttpError(404, "Code not found.");
    else defaultCodeId = body.defaultCodeId;
  }
  // The handle is public (it's the address of your shared codes). null or ""
  // clears it, which takes every shared code offline until you choose one.
  let handle = current.handle;
  if (body.handle !== undefined) {
    if (body.handle === null || body.handle === "") handle = null;
    else {
      const clean = cleanHandle(body.handle);
      if (!clean.ok) throw new HttpError(400, clean.error);
      handle = clean.value;
    }
  }
  if (body.shareByDefault !== undefined && typeof body.shareByDefault !== "boolean") throw new HttpError(400, "shareByDefault must be true or false.");
  const shareByDefault = (body.shareByDefault as boolean | undefined) ?? current.shareByDefault;
  try {
    await saveProfile(c.env.DB, userId, { displayName: name.value, handle, shareByDefault, defaultCodeId, style: style.value });
  } catch (e) {
    // Same answer whether the handle is someone's or was taken a moment ago.
    if (isUniqueClash(e)) throw new HttpError(409, "That handle is taken. Pick another.");
    throw e;
  }
  return c.json(await loadProfile(c.env.DB, userId));
});

/** Everything we hold about you, as a file (Australian Privacy Principle 12: access). */
me.get("/export", async (c) => {
  const user = c.get("user");
  const accounts = await c.env.DB.prepare('SELECT providerId, createdAt FROM "account" WHERE userId = ?1').bind(user.id).all();
  const row = await c.env.DB.prepare('SELECT createdAt FROM "user" WHERE id = ?1').bind(user.id).first<{ createdAt: string }>();
  const data = {
    exportedAt: new Date().toISOString(),
    service: c.env.APP_URL,
    account: { name: user.name, email: user.email, createdAt: row?.createdAt ?? null, signInMethods: accounts.results },
    profile: await loadProfile(c.env.DB, user.id),
    savedCodes: await listCodes(c.env.DB, user.id),
    bookmarks: await listBookmarks(c.env.DB, user.id),
  };
  return new Response(JSON.stringify(data, null, 2), {
    headers: {
      "content-type": "application/json; charset=utf-8",
      "content-disposition": 'attachment; filename="qr-my-data.json"',
    },
  });
});

/**
 * Restore from a file made by /export. It only ever ADDS: codes already in the
 * account stay as they are, and nothing is deleted. Every code goes through
 * the same validation as a typed one. Ids, sharing settings and the account section
 * in the file are ignored: new rows get new ids, and sharing is switched on
 * again by hand, so a file can never re-open a link the owner closed.
 */
me.post("/import", async (c) => {
  const userId = c.get("userId");
  await rateLimit(c.env.RL_WRITE, `user:${userId}`);
  const body = await readJson(c, MAX_IMPORT_BYTES);
  const incoming = body.savedCodes ?? [];
  if (!Array.isArray(incoming)) throw new HttpError(400, "That file isn't a QR data export.");
  const fileProfile = body.profile && typeof body.profile === "object" ? (body.profile as Record<string, unknown>) : {};
  const incomingBookmarks = body.bookmarks ?? [];
  if (!Array.isArray(incomingBookmarks)) throw new HttpError(400, "That file isn't a QR data export.");
  if (!incoming.length && !incomingBookmarks.length && !Object.keys(fileProfile).length) throw new HttpError(400, "That file isn't a QR data export.");

  const existing = await listCodes(c.env.DB, userId);
  const seen = new Map(existing.map((x) => [`${x.label}\n${x.url}`, x.id]));
  const result = { added: 0, duplicates: 0, invalid: 0, overLimit: 0 };
  const idFromFile = new Map<string, string>();
  let room = MAX_CODES_PER_USER - existing.length;
  const at = now();
  const inserts: D1PreparedStatement[] = [];
  for (const raw of incoming) {
    const item = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
    const label = cleanLabel(item.label);
    const url = normaliseUrl(item.url);
    if (!label.ok || !url.ok) {
      result.invalid++;
      continue;
    }
    const key = `${label.value}\n${url.value}`;
    const have = seen.get(key);
    if (have) {
      result.duplicates++;
      if (typeof item.id === "string") idFromFile.set(item.id, have);
      continue;
    }
    if (room <= 0) {
      result.overLimit++;
      continue;
    }
    const id = newId();
    inserts.push(
      c.env.DB.prepare("INSERT INTO saved_code (id, user_id, label, url, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?5)").bind(id, userId, label.value, url.value, at),
    );
    seen.set(key, id);
    if (typeof item.id === "string") idFromFile.set(item.id, id);
    room--;
    result.added++;
  }
  // Bookmarks: same rules as one saved from the scanner. Only adds; an
  // address already bookmarked is skipped, and ids and dates come from us.
  const haveUrls = new Set((await listBookmarks(c.env.DB, userId)).map((b) => b.url));
  let bookmarkRoom = MAX_BOOKMARKS_PER_USER - haveUrls.size;
  let bookmarksAdded = 0;
  for (const raw of incomingBookmarks) {
    const item = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
    const url = normaliseUrl(item.url);
    const label = cleanLabel(item.label);
    if (!url.ok || !label.ok || haveUrls.has(url.value) || bookmarkRoom <= 0) continue;
    inserts.push(c.env.DB.prepare("INSERT INTO bookmark (id, user_id, label, url, created_at) VALUES (?1, ?2, ?3, ?4, ?5)").bind(newId(), userId, label.value, url.value, at));
    haveUrls.add(url.value);
    bookmarkRoom--;
    bookmarksAdded++;
  }
  if (inserts.length) await c.env.DB.batch(inserts);

  // Profile: take the file's name and style when they're valid; the default
  // follows its code to whatever id that code has now (or stays as it is).
  const current = await loadProfile(c.env.DB, userId);
  const name = fileProfile.displayName === undefined ? null : cleanDisplayName(fileProfile.displayName);
  const style = fileProfile.style === undefined ? null : parseStyle(fileProfile.style);
  const mappedDefault = typeof fileProfile.defaultCodeId === "string" ? idFromFile.get(fileProfile.defaultCodeId) : undefined;
  await saveProfile(c.env.DB, userId, {
    // Sharing is never restored: not the handle, not "share new codes", not
    // any code's share. A file can't put anything back on the public web.
    handle: current.handle,
    shareByDefault: current.shareByDefault,
    // An empty name in the file never blanks the one you have now.
    displayName: name?.ok && name.value ? name.value : current.displayName,
    style: style?.ok ? style.value : current.style,
    defaultCodeId: mappedDefault ?? current.defaultCodeId,
  });
  return c.json<ImportResult>({ ...result, bookmarksAdded, profile: await loadProfile(c.env.DB, userId) });
});

/**
 * Delete the account and everything hanging off it. Sessions, sign-in links,
 * the profile and saved codes all go by ON DELETE CASCADE, so one statement
 * removes the lot and nothing is left orphaned.
 */
me.delete("/", async (c) => {
  const body = await readJson(c);
  if (body.confirm !== "DELETE") throw new HttpError(400, 'Type DELETE to confirm.');
  await c.env.DB.prepare('DELETE FROM "user" WHERE id = ?1').bind(c.get("userId")).run();
  const res = c.json({ ok: true });
  for (const name of ["better-auth.session_token", "better-auth.session_data", "__Secure-better-auth.session_token", "__Secure-better-auth.session_data"]) {
    const secure = name.startsWith("__Secure-") ? " Secure;" : "";
    res.headers.append("set-cookie", `${name}=; Path=/; Max-Age=0; HttpOnly;${secure} SameSite=Lax`);
  }
  return res;
});
