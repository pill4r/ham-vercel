// 初始化数据库表结构：npm run db:init（本地开发库或 Neon 均可，幂等）
import { promises as fs } from "fs";
import path from "path";
import pg from "pg";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

async function main() {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    console.error("Missing DATABASE_URL");
    process.exit(1);
  }
  const url = new URL(databaseUrl);
  const needSsl =
    url.hostname.endsWith(".neon.tech") || url.searchParams.get("sslmode") === "require";

  const sqlPath = path.join(__dirname, "schema.sql");
  const sql = await fs.readFile(sqlPath, "utf8");

  const client = new pg.Client({
    connectionString: databaseUrl,
    ssl: needSsl ? { rejectUnauthorized: false } : undefined,
  });
  await client.connect();
  try {
    await client.query(sql);
    console.log("Schema initialized.");
    const { rows } = await client.query(
      "SELECT count(*)::text AS count FROM information_schema.tables WHERE table_name IN ('users','review_cards')",
    );
    console.log(`Tables present: ${rows[0].count}/2`);
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
