// Prints the Better Auth tables for the INSTALLED better-auth with this app's
// options, as SQLite DDL. Regenerate migrations/0001_auth.sql from this on any
// Better Auth upgrade (md-claude: never copy another app's auth migration).
// Usage: node scripts/auth-schema.mjs > /tmp/auth.sql, then diff.
import { getAuthTables } from "better-auth/db";

const tables = getAuthTables({ emailAndPassword: { enabled: true }, account: { encryptOAuthTokens: true } });
const type = (f) => ({ string: "text", number: "integer", boolean: "integer", date: "date" })[f.type] ?? "text";
const out = [];
const indexes = [];
for (const t of Object.values(tables)) {
  const name = t.modelName;
  const cols = [`  "id" text NOT NULL PRIMARY KEY`];
  for (const [key, f] of Object.entries(t.fields)) {
    const col = f.fieldName ?? key;
    let line = `  "${col}" ${type(f)}`;
    if (f.required !== false) line += " NOT NULL";
    if (f.unique) line += " UNIQUE";
    if (f.defaultValue !== undefined && typeof f.defaultValue !== "function") line += ` DEFAULT ${f.defaultValue === false ? 0 : f.defaultValue === true ? 1 : JSON.stringify(f.defaultValue)}`;
    if (f.references) line += ` REFERENCES "${tables[f.references.model]?.modelName ?? f.references.model}" ("${f.references.field}") ON DELETE ${(f.references.onDelete ?? "cascade").toUpperCase()}`;
    cols.push(line);
    if (f.index) indexes.push(`CREATE INDEX "${name}_${col}_idx" ON "${name}" ("${col}");`);
  }
  out.push(`CREATE TABLE "${name}" (\n${cols.join(",\n")}\n);`);
}
console.log(out.concat(indexes).join("\n"));
