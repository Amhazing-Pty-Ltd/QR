import { Hono } from "hono";
import { DEMO_EMAIL_DOMAIN } from "../../shared/limits";
import type { MePayload } from "../../shared/types";
import { cleanDisplayName, parseStyle } from "../../shared/validate";
import { getCode, listCodes, loadProfile, saveProfile } from "../data";
import type { Env } from "../env";
import { HttpError, rateLimit, readJson, type Vars } from "../lib";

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
  await saveProfile(c.env.DB, userId, { displayName: name.value, defaultCodeId, style: style.value });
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
  };
  return new Response(JSON.stringify(data, null, 2), {
    headers: {
      "content-type": "application/json; charset=utf-8",
      "content-disposition": 'attachment; filename="qr-my-data.json"',
    },
  });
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
