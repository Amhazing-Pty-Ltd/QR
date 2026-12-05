import { Hono } from "hono";
import { MAX_BOOKMARKS_PER_USER } from "../../shared/limits";
import type { Bookmark } from "../../shared/types";
import { cleanLabel, normaliseUrl } from "../../shared/validate";
import type { Env } from "../env";
import { HttpError, newId, now, rateLimit, readJson, type Vars } from "../lib";

/**
 * Bookmarks: addresses read with the scanner and kept, so a code scanned on a
 * phone can be opened on a laptop. Same rules as saved codes: the user id
 * comes from the session and is in every WHERE, http(s) addresses only with
 * the same validation, a per-user cap, and not-yours answers like not-found.
 */
export const bookmarks = new Hono<{ Bindings: Env; Variables: Vars }>();

interface Row {
  id: string;
  label: string;
  url: string;
  created_at: string;
}
const toBookmark = (r: Row): Bookmark => ({ id: r.id, label: r.label, url: r.url, createdAt: r.created_at });

export async function listBookmarks(db: D1Database, userId: string): Promise<Bookmark[]> {
  const { results } = await db.prepare("SELECT id, label, url, created_at FROM bookmark WHERE user_id = ?1 ORDER BY created_at DESC").bind(userId).all<Row>();
  return results.map(toBookmark);
}

bookmarks.get("/", async (c) => c.json(await listBookmarks(c.env.DB, c.get("userId"))));

/**
 * Body: { url, label? }. Without a label the host name is used. Bookmarking
 * an address that's already there moves it to the top (and takes the new
 * label if one was given) rather than making a second copy.
 */
bookmarks.post("/", async (c) => {
  const userId = c.get("userId");
  await rateLimit(c.env.RL_WRITE, `user:${userId}`);
  const body = await readJson(c);
  const url = normaliseUrl(body.url);
  if (!url.ok) throw new HttpError(400, url.error);
  const given = body.label === undefined || body.label === null || body.label === "" ? null : cleanLabel(body.label);
  if (given && !given.ok) throw new HttpError(400, given.error);
  const at = now();

  const existing = await c.env.DB.prepare("SELECT id, label FROM bookmark WHERE user_id = ?1 AND url = ?2").bind(userId, url.value).first<{ id: string; label: string }>();
  if (existing) {
    await c.env.DB.prepare("UPDATE bookmark SET label = ?1, created_at = ?2 WHERE id = ?3 AND user_id = ?4")
      .bind(given?.ok ? given.value : existing.label, at, existing.id, userId)
      .run();
    return c.json(toBookmark({ id: existing.id, label: given?.ok ? given.value : existing.label, url: url.value, created_at: at }));
  }

  const count = await c.env.DB.prepare("SELECT COUNT(*) AS n FROM bookmark WHERE user_id = ?1").bind(userId).first<{ n: number }>();
  if ((count?.n ?? 0) >= MAX_BOOKMARKS_PER_USER) {
    throw new HttpError(409, `You can keep up to ${MAX_BOOKMARKS_PER_USER} bookmarks. Delete one to make room.`);
  }
  const label = given?.ok ? given.value : new URL(url.value).hostname.slice(0, 80);
  const id = newId();
  await c.env.DB.prepare("INSERT INTO bookmark (id, user_id, label, url, created_at) VALUES (?1, ?2, ?3, ?4, ?5)").bind(id, userId, label, url.value, at).run();
  return c.json(toBookmark({ id, label, url: url.value, created_at: at }), 201);
});

/** Rename. Only the label can change; anything else in the body is ignored. */
bookmarks.put("/:id", async (c) => {
  const userId = c.get("userId");
  await rateLimit(c.env.RL_WRITE, `user:${userId}`);
  const body = await readJson(c);
  const label = cleanLabel(body.label);
  if (!label.ok) throw new HttpError(400, label.error);
  const res = await c.env.DB.prepare("UPDATE bookmark SET label = ?1 WHERE id = ?2 AND user_id = ?3").bind(label.value, c.req.param("id"), userId).run();
  if (!res.meta.changes) throw new HttpError(404, "Bookmark not found.");
  const row = await c.env.DB.prepare("SELECT id, label, url, created_at FROM bookmark WHERE id = ?1 AND user_id = ?2").bind(c.req.param("id"), userId).first<Row>();
  return c.json(toBookmark(row!));
});

bookmarks.delete("/:id", async (c) => {
  const userId = c.get("userId");
  await rateLimit(c.env.RL_WRITE, `user:${userId}`);
  const res = await c.env.DB.prepare("DELETE FROM bookmark WHERE id = ?1 AND user_id = ?2").bind(c.req.param("id"), userId).run();
  if (!res.meta.changes) throw new HttpError(404, "Bookmark not found.");
  return c.json({ ok: true });
});
