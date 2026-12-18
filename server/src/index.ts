import { createApp } from './app';
import { config } from './config';
import { db } from './db/prisma';
import { startPlayerCountCollector } from './steam/rising';

createApp().listen(config.port, () => {
  console.log(`Steamlo API listening on http://localhost:${config.port}`);
  // Hourly player counts behind the Rising list. Only the real server collects, never tests.
  startPlayerCountCollector(db);
  if (!config.steamApiKey) {
    console.warn('STEAM_API_KEY not set: /api/players endpoints will return 503.');
  }
});
