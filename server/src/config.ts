function parseList(value: string | undefined, fallback: string[]): string[] {
  if (!value) return fallback;
  return value
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

export const config = {
  port: Number(process.env.PORT) || 3000,
  corsOrigins: parseList(process.env.CORS_ORIGINS, [
    'http://localhost:5173',
    'capacitor://localhost',
    'https://localhost',
  ]),
  steamApiKey: process.env.STEAM_API_KEY || null,
} as const;
