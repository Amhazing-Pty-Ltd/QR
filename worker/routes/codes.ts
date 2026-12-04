import { Hono } from "hono";
import { MAX_CODES_PER_USER } from "../../shared/limits";
import { cleanLabel, normaliseUrl } from "../../shared/validate";
import { countCodes, getCode, listCodes } from "../data";
import type { Env } from "../env";
import { HttpError, newId, now, rateLimit, readJson, type Vars } from "../lib";

export const codes = new Hono<{ Bindings: Env; Variables: Vars }>();

codes.get("/", async (c) => c.json(await listCodes(c.env.DB, c.get("userId"))));

codes.post("/", async (c) => {
  const userId = c.get("userId");
  await rateLimit(c.env.RL_WRITE, `user:${userId}`);
  const body = await readJson(c);
  const label = cleanLabel(body.label);
  if (!label.ok) throw new HttpError(400, label.error);
  const url = normaliseUrl(body.url);
  if (!url.ok) throw new HttpError(400, url.error);
  if ((await countCodes(c.env.DB, userId)) >= MAX_CODES_PER_USER) {
    throw new HttpError(409, `You can keep up to ${MAX_CODES_PER_USER} codes. Delete one to make room.`);
  }
  const id = newId();
  const at = now();
  await c.env.DB.prepare("INSERT INTO saved_code (id, user_id, label, url, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?5)")
    .bind(id, userId, label.value, url.value, at)
    .run();
  return c.json(await getCode(c.env.DB, userId, id), 201);
});

codes.put("/:id", async (c) => {
  const userId = c.get("userId");
  await rateLimit(c.env.RL_WRITE, `user:${userId}`);
  const existing = await getCode(c.env.DB, userId, c.req.param("id"));
  if (!existing) throw new HttpError(404, "Code not found.");
  const body = await readJson(c);
  // Only label and url can change; any other key in the body is ignored.
  const label = cleanLabel(body.label ?? existing.label);
  if (!label.ok) throw new HttpError(400, label.error);
  const url = normaliseUrl(body.url ?? existing.url);
  if (!url.ok) throw new HttpError(400, url.error);
  await c.env.DB.prepare("UPDATE saved_code SET label = ?1, url = ?2, updated_at = ?3 WHERE id = ?4 AND user_id = ?5")
    .bind(label.value, url.value, now(), existing.id, userId)
    .run();
  return c.json(await getCode(c.env.DB, userId, existing.id));
});

codes.delete("/:id", async (c) => {
  const userId = c.get("userId");
  await rateLimit(c.env.RL_WRITE, `user:${userId}`);
  const res = await c.env.DB.prepare("DELETE FROM saved_code WHERE id = ?1 AND user_id = ?2").bind(c.req.param("id"), userId).run();
  // Same answer for "not yours" and "doesn't exist": no confirming that an id is real.
  if (!res.meta.changes) throw new HttpError(404, "Code not found.");
  return c.json({ ok: true });
});
