// Minimal D1-compatible adapter over node:sqlite, so tests exercise the real schema.sql
// instead of a hand-written mock.
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
export const SCHEMA_SQL = readFileSync(join(here, "../../schema.sql"), "utf8");

export function makeD1(schema = SCHEMA_SQL) {
  const raw = new DatabaseSync(":memory:");
  raw.exec(schema);
  return {
    raw,
    async batch(statements) {
      raw.exec('BEGIN');
      try {
        const rows = statements.map(s => ({results:s.execute()}));
        raw.exec('COMMIT');
        return rows;
      } catch(error) { raw.exec('ROLLBACK'); throw error; }
    },
    prepare(sql) {
      let args = [];
      const api = {
        execute() { return raw.prepare(sql).all(...args); },
        bind(...values) {
          args = values;
          return api;
        },
        async first() {
          const row = raw.prepare(sql).get(...args);
          return row === undefined ? null : row;
        },
        async run() {
          const res = raw.prepare(sql).run(...args);
          return { success: true, meta: { changes: Number(res.changes) } };
        },
        async all() {
          return { results: raw.prepare(sql).all(...args) };
        },
      };
      return api;
    },
  };
}

export function count(db, table, where = "", ...args) {
  const sql = `SELECT COUNT(*) AS n FROM ${table}${where ? ` WHERE ${where}` : ""}`;
  return Number(db.raw.prepare(sql).get(...args).n);
}
