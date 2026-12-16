import { createApp } from './app';
import { config } from './config';

createApp().listen(config.port, () => {
  console.log(`Steamlo API listening on http://localhost:${config.port}`);
  if (!config.steamApiKey) {
    console.warn('STEAM_API_KEY not set: /api/players endpoints will return 503.');
  }
});
