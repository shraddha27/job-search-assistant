import pg from "pg";

const { Pool } = pg;

if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL is missing");
}

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false },
});

try {
  const result = await pool.query(`
    SELECT current_database() AS database,
           current_timestamp AS connected_at
  `);

  console.log("Neon connection successful!");
  console.log(result.rows[0]);
} catch (error) {
  console.error("Neon connection failed:", error.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}