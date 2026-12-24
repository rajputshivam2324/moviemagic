// Apply the migrations in db/migrations: npm run db:migrate. Safe to re-run.
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { db } from "./client";

await migrate(db, { migrationsFolder: "db/migrations" });
console.log("database is up to date");
process.exit(0);
