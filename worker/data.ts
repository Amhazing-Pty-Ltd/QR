// Every query that touches a user's rows takes the user id from the session
// (never from the request) and puts it in the WHERE clause. A row id on its
// own never reaches data: that is the whole defence against IDOR.
import { MAX_SHARE_NAME_LENGTH } from "../shared/limits";
import { DEFAULT_STYLE, type Profile, type QrStyle, type SavedCode, type SharedCodeView, type SharedListView } from "../shared/types";
import { parseStyle } from "../shared/validate";
import { newId, now } from "./lib";

interface CodeRow {
  id: string;
  label: string;
  url: string;
  created_at: string;
  updated_at: string;
  share_name: string | null;
  share_show_name: number | null;
}

const toCode = (r: CodeRow): SavedCode => ({
  id: r.id,
  label: r.label,
  url: r.url,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
  share: r.share_name ? { name: r.share_name, showName: r.share_show_name === 1 } : null,
});

// The share row is joined on BOTH code and owner, so a share can only ever
// attach to a code of the user it belongs to. Rows left by migration 0003
// have no name and count as not shared. (Written out twice on purpose:
// tests/policy.test.ts refuses any interpolation inside prepare().)
export async function listCodes(db: D1Database, userId: string): Promise<SavedCode[]> {
  const { results } = await db
    .prepare(
      `SELECT c.id, c.label, c.url, c.created_at, c.updated_at, s.name AS share_name, s.show_name AS share_show_name
       FROM saved_code c LEFT JOIN code_share s ON s.code_id = c.id AND s.user_id = c.user_id AND s.name IS NOT NULL
       WHERE c.user_id = ?1 ORDER BY c.updated_at DESC`,
    )
    .bind(userId)
    .all<CodeRow>();
  return results.map(toCode);
}

export async function getCode(db: D1Database, userId: string, id: string): Promise<SavedCode | null> {
  const row = await db
    .prepare(
      `SELECT c.id, c.label, c.url, c.created_at, c.updated_at, s.name AS share_name, s.show_name AS share_show_name
       FROM saved_code c LEFT JOIN code_share s ON s.code_id = c.id AND s.user_id = c.user_id AND s.name IS NOT NULL
       WHERE c.id = ?1 AND c.user_id = ?2`,
    )
    .bind(id, userId)
    .first<CodeRow>();
  return row ? toCode(row) : null;
}

/** A D1 error from a UNIQUE index: the handle or short name is already taken. */
export const isUniqueClash = (e: unknown) => e instanceof Error && /UNIQUE constraint failed/i.test(e.message);

/**
 * A short name for one of this user's codes that none of their other shared
 * codes uses: "menu", then "menu-2", "menu-3" and so on.
 */
export async function freeShareName(db: D1Database, userId: string, codeId: string, base: string): Promise<string> {
  const { results } = await db
    .prepare("SELECT name FROM code_share WHERE user_id = ?1 AND code_id != ?2 AND name IS NOT NULL")
    .bind(userId, codeId)
    .all<{ name: string }>();
  const taken = new Set(results.map((r) => r.name));
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) {
    const suffix = `-${n}`;
    const candidate = base.slice(0, MAX_SHARE_NAME_LENGTH - suffix.length).replace(/-+$/, "") + suffix;
    if (!taken.has(candidate)) return candidate;
  }
}

/**
 * Share a code (or change its short name or the show-my-name setting). The
 * slug column is an internal key only; the address is /@handle/name. The
 * caller has already checked the code is this user's. A short name another of
 * their codes uses throws a UNIQUE clash (see isUniqueClash).
 */
export async function upsertShare(db: D1Database, userId: string, codeId: string, name: string, showName: boolean): Promise<void> {
  await db
    .prepare(
      `INSERT INTO code_share (slug, code_id, user_id, show_name, name, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)
       ON CONFLICT (code_id) DO UPDATE SET show_name = ?4, name = ?5 WHERE code_share.user_id = ?3`,
    )
    .bind(newId(), codeId, userId, showName ? 1 : 0, name, now())
    .run();
}

/** Stop sharing: the row goes, and the address answers 404 from then on. */
export async function deleteShare(db: D1Database, userId: string, codeId: string): Promise<boolean> {
  const res = await db.prepare("DELETE FROM code_share WHERE code_id = ?1 AND user_id = ?2").bind(codeId, userId).run();
  return res.meta.changes > 0;
}

/**
 * The public view of one shared code. Built field by field: no ids, no email,
 * no timestamps, and the name only when the owner ticked the box AND set a
 * display name (never the Google account name).
 */
export async function sharedView(db: D1Database, handle: string, name: string): Promise<SharedCodeView | null> {
  const row = await db
    .prepare(
      `SELECT c.label, c.url, s.show_name, p.display_name, p.style
       FROM profile p
       JOIN code_share s ON s.user_id = p.user_id
       JOIN saved_code c ON c.id = s.code_id AND c.user_id = s.user_id
       WHERE p.handle = ?1 AND s.name = ?2`,
    )
    .bind(handle, name)
    .first<{ label: string; url: string; show_name: number; display_name: string | null; style: string | null }>();
  if (!row) return null;
  const shownName = row.display_name?.trim() ?? "";
  return { handle, name, label: row.label, url: row.url, style: storedStyle(row.style), sharedBy: row.show_name === 1 && shownName ? shownName : null };
}

/**
 * /@handle: only the codes this person has shared. A handle with nothing
 * shared answers null (a 404), exactly like a handle nobody has, so choosing
 * a handle reveals nothing until you share something.
 */
export async function sharedList(db: D1Database, handle: string): Promise<SharedListView | null> {
  const { results } = await db
    .prepare(
      `SELECT s.name, c.label, c.url, p.style
       FROM profile p
       JOIN code_share s ON s.user_id = p.user_id AND s.name IS NOT NULL
       JOIN saved_code c ON c.id = s.code_id AND c.user_id = s.user_id
       WHERE p.handle = ?1 ORDER BY c.label COLLATE NOCASE, s.name`,
    )
    .bind(handle)
    .all<{ name: string; label: string; url: string; style: string | null }>();
  if (!results.length) return null;
  return { handle, style: storedStyle(results[0].style), codes: results.map((r) => ({ name: r.name, label: r.label, url: r.url })) };
}

/** A stored style, or the default if it's missing or no longer valid. */
function storedStyle(json: string | null): QrStyle {
  if (json) {
    try {
      const parsed = parseStyle(JSON.parse(json));
      if (parsed.ok) return parsed.value;
    } catch {
      /* a bad stored value falls back to the default rather than breaking the page */
    }
  }
  return { ...DEFAULT_STYLE };
}

export async function countCodes(db: D1Database, userId: string): Promise<number> {
  const row = await db.prepare("SELECT COUNT(*) AS n FROM saved_code WHERE user_id = ?1").bind(userId).first<{ n: number }>();
  return row?.n ?? 0;
}

export async function loadProfile(db: D1Database, userId: string): Promise<Profile> {
  const row = await db
    .prepare("SELECT display_name, handle, share_by_default, default_code_id, style FROM profile WHERE user_id = ?1")
    .bind(userId)
    .first<{ display_name: string | null; handle: string | null; share_by_default: number; default_code_id: string | null; style: string }>();
  if (!row) return { displayName: "", handle: null, shareByDefault: false, defaultCodeId: null, style: { ...DEFAULT_STYLE } };
  return {
    displayName: row.display_name ?? "",
    handle: row.handle,
    shareByDefault: row.share_by_default === 1,
    defaultCodeId: row.default_code_id,
    style: storedStyle(row.style),
  };
}

/** Throws a UNIQUE clash (see isUniqueClash) when someone else has the handle. */
export async function saveProfile(db: D1Database, userId: string, p: Profile): Promise<void> {
  await db
    .prepare(
      `INSERT INTO profile (user_id, display_name, default_code_id, style, updated_at, handle, share_by_default)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
       ON CONFLICT (user_id) DO UPDATE SET display_name = ?2, default_code_id = ?3, style = ?4, updated_at = ?5, handle = ?6, share_by_default = ?7`,
    )
    .bind(userId, p.displayName, p.defaultCodeId, JSON.stringify(p.style), now(), p.handle, p.shareByDefault ? 1 : 0)
    .run();
}
