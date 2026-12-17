import { defineConfig } from 'prisma/config';

// The Prisma CLI doesn't load .env files itself.
try {
  process.loadEnvFile();
} catch {
  // No .env (e.g. CI or production): rely on the real environment.
}

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  datasource: { url: process.env.DATABASE_URL ?? '' },
});
