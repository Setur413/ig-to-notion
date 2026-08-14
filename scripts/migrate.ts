// Minimal migration runner: applies every .sql file in /migrations, in
// filename order, inside a transaction. Not idempotent tracking (no
// schema_migrations table) — fine for a single-environment initial setup,
// but swap in a real migration tool (e.g. node-pg-migrate) before this
// project has more than one or two migrations.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { Client } from "pg";

async function main() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    console.error("DATABASE_URL is not set");
    process.exit(1);
  }

  const dir = path.resolve(__dirname, "../migrations");
  const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();

  const client = new Client({ connectionString, ssl: { rejectUnauthorized: false } });
  await client.connect();

  try {
    for (const file of files) {
      console.log(`Applying ${file}...`);
      const sql = readFileSync(path.join(dir, file), "utf8");
      await client.query(sql);
    }
    console.log("Migrations applied successfully.");
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error("Migration failed:", err);
  process.exit(1);
});
