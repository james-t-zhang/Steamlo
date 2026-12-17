function parseList(value: string | undefined, fallback: string[]): string[] {
  if (!value) return fallback;
  return value
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

export const config = {
  port: Number(process.env.PORT) || 3000,
  isProduction: process.env.NODE_ENV === 'production',
  corsOrigins: parseList(process.env.CORS_ORIGINS, [
    'http://localhost:5173',
    'capacitor://localhost',
    'https://localhost',
  ]),
  /** Set when running behind a reverse proxy (Railway, Render) so rate limits see real client IPs. */
  trustProxy: process.env.TRUST_PROXY === 'true',
  steamApiKey: process.env.STEAM_API_KEY || null,
  databaseUrl: process.env.DATABASE_URL ?? '',
  /** SMTP connection URL, e.g. smtps://user:pass@smtp.example.com:465. Unset: emails are logged to the console. */
  smtpUrl: process.env.SMTP_URL || null,
  emailFrom: process.env.EMAIL_FROM || 'Steamlo <no-reply@steamlo.local>',
  /** OAuth client ID (Web application) from Google Cloud Console. Unset: Google sign-in is hidden. */
  googleClientId: process.env.GOOGLE_CLIENT_ID || null,
  /** OAuth2 app from discord.com/developers. Both unset: Discord sign-in is hidden. */
  discordClientId: process.env.DISCORD_CLIENT_ID || null,
  discordClientSecret: process.env.DISCORD_CLIENT_SECRET || null,
  /** Max auth requests (sign in, sign up, codes) per IP per 15 minutes. */
  authRateLimit: Number(process.env.AUTH_RATE_LIMIT) || 30,
} as const;
