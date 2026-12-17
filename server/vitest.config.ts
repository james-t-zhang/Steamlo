import { defineConfig } from 'vitest/config';

try {
  process.loadEnvFile();
} catch {
  // CI provides env vars directly.
}

const testDatabaseUrl = process.env.TEST_DATABASE_URL ?? '';

export default defineConfig({
  test: {
    // Database tests run against TEST_DATABASE_URL, never the dev database.
    env: { DATABASE_URL: testDatabaseUrl, NODE_ENV: 'test' },
    globalSetup: testDatabaseUrl ? ['./test/globalSetup.ts'] : [],
    // Several files share the test database and reset it between tests, so run files one at a time.
    fileParallelism: false,
  },
});
