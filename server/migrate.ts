import type { Database } from "bun:sqlite";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

/** Applies new migrations/*.sql in order. Uses wrangler's table name, so a D1 export can be used as is. */
export function migrate(db: Database, dir: string): string[] {
  db.run(
    "CREATE TABLE IF NOT EXISTS d1_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL)",
  );
  const done = new Set(db.query<{ name: string }, []>("SELECT name FROM d1_migrations").all().map((r) => r.name));
  const pending = readdirSync(dir)
    .filter((f) => f.endsWith(".sql") && !done.has(f))
    .sort();
  for (const name of pending) {
    db.transaction(() => {
      db.run(readFileSync(path.join(dir, name), "utf8"));
      db.run("INSERT INTO d1_migrations (name) VALUES (?)", [name]);
    })();
  }
  return pending;
}
