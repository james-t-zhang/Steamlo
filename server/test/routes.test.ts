import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app';
import { clearStoreCaches } from '../src/steam/store';
import { hadesDetails, hadesSearch, mockFetch } from './helpers';

const app = createApp();

beforeEach(() => clearStoreCaches());
afterEach(() => vi.unstubAllGlobals());

describe('GET /api/games/search', () => {
  it('returns results', async () => {
    mockFetch(() => ({ body: hadesSearch }));
    const res = await request(app).get('/api/games/search?q=hades');
    expect(res.status).toBe(200);
    expect(res.body.results).toHaveLength(2);
  });

  it.each([
    ['missing q', '/api/games/search'],
    ['blank q', '/api/games/search?q=%20%20'],
    ['long q', `/api/games/search?q=${'a'.repeat(101)}`],
    ['bad cc', '/api/games/search?q=hades&cc=usa'],
  ])('400 on %s', async (_name, path) => {
    const res = await request(app).get(path);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('bad_request');
  });
});

describe('GET /api/games/:appId', () => {
  it('returns details', async () => {
    mockFetch(() => ({ body: hadesDetails }));
    const res = await request(app).get('/api/games/1145360');
    expect(res.status).toBe(200);
    expect(res.body.name).toBe('Hades');
  });

  it('400 on a non-numeric id', async () => {
    expect((await request(app).get('/api/games/abc')).status).toBe(400);
  });

  it('404 when Steam has no such app', async () => {
    mockFetch(() => ({ body: { '42': { success: false } } }));
    const res = await request(app).get('/api/games/42');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('not_found');
  });

  it('502 when Steam is down', async () => {
    mockFetch(() => ({ status: 503 }));
    expect((await request(app).get('/api/games/1145360')).status).toBe(502);
  });
});

describe('GET /api/players/:steamId', () => {
  it('400 on an invalid SteamID', async () => {
    expect((await request(app).get('/api/players/123')).status).toBe(400);
  });
});

describe('misc', () => {
  it('404 JSON for unknown API routes', async () => {
    const res = await request(app).get('/api/nope');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('not_found');
  });
});
