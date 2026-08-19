import { Pool } from "pg";

let pool: Pool | null = null;

// Serverless 环境下复用全局连接池，避免每次请求新建连接
export function getDb(): Pool {
  if (pool) return pool;
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL is not set");
  }
  // Neon 连接串可能带 sslmode=require；pg 直连 Neon 需要 TLS
  const url = new URL(connectionString);
  const needSsl = url.hostname.endsWith(".neon.tech") || url.searchParams.get("sslmode") === "require";
  pool = new Pool({
    connectionString,
    max: 5,
    ssl: needSsl ? { rejectUnauthorized: false } : undefined,
  });
  pool.on("error", (err) => {
    console.error("Unexpected pg pool error:", err.message);
  });
  return pool;
}
