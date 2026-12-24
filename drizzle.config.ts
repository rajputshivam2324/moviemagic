// `npx drizzle-kit generate` writes a migration from db/schema.ts; `npm run db:migrate` applies it.
import { defineConfig } from "drizzle-kit";

export default defineConfig({
  dialect: "postgresql",
  schema: "./db/schema.ts",
  out: "./db/migrations",
});
