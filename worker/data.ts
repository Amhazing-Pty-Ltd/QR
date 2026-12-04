// Every query that touches a user's rows takes the user id from the session
// (never from the request) and puts it in the WHERE clause. A row id on its
// own never reaches data: that is the whole defence against IDOR.
import { DEFAULT_STYLE, type Profile, type QrStyle, type SavedCode, type SharedCodeView } from "../shared/types";
import { parseStyle } from "../shared/validate";
import { now } from "./lib";

interface CodeRow {
  id: string;
  label: string;
  url: string;
  created_at: string;
  updated_at: string;
  share_slug: string | null;
  share_show_name: number | null;
}

const toCode = (r: CodeRow): SavedCode => ({
  id: r.id,
  label: r.label,
  url: r.url,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
  share: r.share_slug ? { slug: r.share_slug, showName: r.share_show_name === 1 } : null,
});

// The share row is joined on BOTH code and owner, so a share can only ever
// attach to a code of the user it belongs to. (Written out twice on purpose:
// tests/policy.test.ts refuses any interpolation inside prepare().)
export async function listCodes(db: D1Database, userId: string): Promise<SavedCode[]> {
  const { results } = await db
    .prepare(
      `SELECT c.id, c.label, c.url, c.created_at, c.updated_at, s.slug AS share_slug, s.show_name AS share_show_name
       FROM saved_code c LEFT JOIN code_share s ON s.code_id = c.id AND s.user_id = c.user_id
       WHERE c.user_id = ?1 ORDER BY c.updated_at DESC`,
    )
    .bind(userId)
    .all<CodeRow>();
  return results.map(toCode);
}

export async function getCode(db: D1Database, userId: string, id: string): Promise<SavedCode | null> {
  const row = await db
    .prepare(
      `SELECT c.id, c.label, c.url, c.created_at, c.updated_at, s.slug AS share_slug, s.show_name AS share_show_name
       FROM saved_code c LEFT JOIN code_share s ON s.code_id = c.id AND s.user_id = c.user_id
       WHERE c.id = ?1 AND c.user_id = ?2`,
    )
    .bind(id, userId)
    .first<CodeRow>();
  return row ? toCode(row) : null;
}

/**
 * Switch a share link on (or change whether it shows the owner's name). The
 * slug is kept if one exists, so changing the name setting never breaks a
 * link already sent. The caller has already checked the code is this user's.
 */
export async function upsertShare(db: D1Database, userId: string, codeId: string, slug: string, showName: boolean): Promise<void> {
  await db
    .prepare(
      `INSERT INTO code_share (slug, code_id, user_id, show_name, created_at) VALUES (?1, ?2, ?3, ?4, ?5)
       ON CONFLICT (code_id) DO UPDATE SET show_name = ?4 WHERE code_share.user_id = ?3`,
    )
    .bind(slug, codeId, userId, showName ? 1 : 0, now())
    .run();
}

/** Revoke: the row goes, and with it the only thing that made the link work. */
export async function deleteShare(db: D1Database, userId: string, codeId: string): Promise<boolean> {
  const res = await db.prepare("DELETE FROM code_share WHERE code_id = ?1 AND user_id = ?2").bind(codeId, userId).run();
  return res.meta.changes > 0;
}

/**
 * The anonymous view of a shared code. Built field by field: no ids, no email,
 * no timestamps, and the name only when the owner ticked the box AND set a
 * display name (never the Google account name).
 */
export async function sharedView(db: D1Database, slug: string): Promise<SharedCodeView | null> {
  const row = await db
    .prepare(
      `SELECT c.label, c.url, s.show_name, p.display_name, p.style
       FROM code_share s
       JOIN saved_code c ON c.id = s.code_id AND c.user_id = s.user_id
       LEFT JOIN profile p ON p.user_id = s.user_id
       WHERE s.slug = ?1`,
    )
    .bind(slug)
    .first<{ label: string; url: string; show_name: number; display_name: string | null; style: string | null }>();
  if (!row) return null;
  const name = row.display_name?.trim() ?? "";
  return { label: row.label, url: row.url, style: storedStyle(row.style), sharedBy: row.show_name === 1 && name ? name : null };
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
    .prepare("SELECT display_name, default_code_id, style FROM profile WHERE user_id = ?1")
    .bind(userId)
    .first<{ display_name: string | null; default_code_id: string | null; style: string }>();
  if (!row) return { displayName: "", defaultCodeId: null, style: { ...DEFAULT_STYLE } };
  return { displayName: row.display_name ?? "", defaultCodeId: row.default_code_id, style: storedStyle(row.style) };
}

export async function saveProfile(db: D1Database, userId: string, p: Profile): Promise<void> {
  await db
    .prepare(
      `INSERT INTO profile (user_id, display_name, default_code_id, style, updated_at)
       VALUES (?1, ?2, ?3, ?4, ?5)
       ON CONFLICT (user_id) DO UPDATE SET display_name = ?2, default_code_id = ?3, style = ?4, updated_at = ?5`,
    )
    .bind(userId, p.displayName, p.defaultCodeId, JSON.stringify(p.style), now())
    .run();
}
