import { PrismaPg } from '@prisma/adapter-pg';
import { config } from '../config';
import { PrismaClient } from '../generated/prisma/client';

export type Db = PrismaClient;

/** Shared client. Prisma 7 talks to Postgres through the `pg` driver adapter. */
export const db: Db = new PrismaClient({
  adapter: new PrismaPg({ connectionString: config.databaseUrl }),
});
