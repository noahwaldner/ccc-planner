import type { Database, SQLQueryBindings } from "bun:sqlite";

/**
 * The part of Cloudflare's D1 API that the app uses, on top of a local SQLite file, so worker/ runs
 * the same queries on both platforms.
 */
class Statement {
  constructor(
    private db: Database,
    private sql: string,
    private params: SQLQueryBindings[] = [],
  ) {}

  bind(...params: SQLQueryBindings[]) {
    return new Statement(this.db, this.sql, params);
  }

  /** Runs right away; D1 returns rows for every statement, so a write without RETURNING gives []. */
  execute() {
    return { success: true, meta: {}, results: this.db.query(this.sql).all(...this.params) };
  }

  async all() {
    return this.execute();
  }

  async run() {
    return this.execute();
  }

  async first() {
    return this.execute().results[0] ?? null;
  }
}

export function sqliteAsD1(db: Database): D1Database {
  const d1 = {
    prepare: (sql: string) => new Statement(db, sql),
    /** Like D1: all statements succeed or none do. */
    batch: async (statements: Statement[]) => db.transaction(() => statements.map((s) => s.execute()))(),
  };
  return d1 as unknown as D1Database;
}
