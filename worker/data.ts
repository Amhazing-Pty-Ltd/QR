// Every query that touches a user's rows takes the user id from the session
// (never from the request) and puts it in the WHERE clause. A row id on its
// own never reaches data: that is the whole defence against IDOR.
import { DEFAULT_STYLE, type Profile, type SavedCode } from "../shared/types";
import { parseStyle } from "../shared/validate";
import { now } from "./lib";

interface CodeRow {
  id: string;
  label: string;
  url: string;
  created_at: string;
  updated_at: string;
}

const toCode = (r: CodeRow): SavedCode => ({ id: r.id, label: r.label, url: r.url, createdAt: r.created_at, updatedAt: r.updated_at });

export async function listCodes(db: D1Database, userId: string): Promise<SavedCode[]> {
  const { results } = await db
    .prepare("SELECT id, label, url, created_at, updated_at FROM saved_code WHERE user_id = ?1 ORDER BY updated_at DESC")
    .bind(userId)
    .all<CodeRow>();
  return results.map(toCode);
}

export async function getCode(db: D1Database, userId: string, id: string): Promise<SavedCode | null> {
  const row = await db
    .prepare("SELECT id, label, url, created_at, updated_at FROM saved_code WHERE id = ?1 AND user_id = ?2")
    .bind(id, userId)
    .first<CodeRow>();
  return row ? toCode(row) : null;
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
  let style = { ...DEFAULT_STYLE };
  try {
    const parsed = parseStyle(JSON.parse(row.style));
    if (parsed.ok) style = parsed.value;
  } catch {
    /* a bad stored value falls back to the default rather than breaking the page */
  }
  return { displayName: row.display_name ?? "", defaultCodeId: row.default_code_id, style };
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
