// The one Postgres connection pool. Any Postgres works (Neon in production).
import { attachDatabasePool } from "@vercel/functions/db-connections";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as schema from "./schema";

export type Database = NodePgDatabase<typeof schema>;

function connect(): Database {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set: put a Postgres connection string in .env.local (see .env.example)");
  const pool = new pg.Pool({
    // pg already verifies the certificate for "require"; saying so silences its warning
    connectionString: url.replace(/([?&]sslmode=)require\b/, "$1verify-full"),
    max: 5,
    idleTimeoutMillis: 5_000,
    connectionTimeoutMillis: 30_000, // a sleeping database takes a moment to wake
    // without these a connection the network silently dropped is waited on for ever
    keepAlive: true,
    query_timeout: 60_000,
    allowExitOnIdle: true,
  });
  pool.on("error", (e) => console.error("[db] idle connection lost:", e.message)); // the pool replaces it
  attachDatabasePool(pool); // lets Vercel close idle connections before it freezes the function
  return drizzle(pool, { schema });
}

let real: Database | undefined;
/** Connects on first use, so a build or a test that never queries needs no database. */
export const db = new Proxy({} as Database, {
  get(_, key) {
    real ??= connect();
    const value = Reflect.get(real, key, real);
    return typeof value === "function" ? value.bind(real) : value;
  },
});
export { schema };
export const now = () => Date.now();
