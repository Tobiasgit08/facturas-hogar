import { neon } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-http";
import * as schema from "./schema";

function createDb() {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error(
      "DATABASE_URL no está configurada. Agregala en .env.local."
    );
  }
  const sql = neon(databaseUrl);
  return drizzle(sql, { schema });
}

type DbInstance = ReturnType<typeof createDb>;

let cachedDb: DbInstance | null = null;

export function getDb(): DbInstance {
  if (!cachedDb) {
    cachedDb = createDb();
  }
  return cachedDb;
}
