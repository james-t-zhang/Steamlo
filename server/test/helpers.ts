import { vi } from 'vitest';

type Responder = (url: URL) => { status?: number; body?: unknown } | undefined;

/** Replaces global fetch. Unmatched URLs fail the test loudly instead of hitting Steam. */
export function mockFetch(respond: Responder) {
  const fn = vi.fn(async (input: string | URL | Request) => {
    const url = new URL(input instanceof Request ? input.url : input);
    const reply = respond(url);
    if (!reply) throw new Error(`Unexpected fetch: ${url}`);
    return new Response(JSON.stringify(reply.body ?? null), {
      status: reply.status ?? 200,
      headers: { 'Content-Type': 'application/json' },
    });
  });
  vi.stubGlobal('fetch', fn);
  return fn;
}

export const hadesSearch = {
  total: 2,
  items: [
    {
      type: 'app',
      name: 'Hades',
      id: 1145360,
      price: { currency: 'USD', initial: 2499, final: 2499 },
      tiny_image: 'https://example.test/1145360/capsule.jpg',
      metascore: '93',
      platforms: { windows: true, mac: true, linux: false },
    },
    {
      type: 'app',
      name: "Hades' Star",
      id: 755800,
      tiny_image: 'https://example.test/755800/capsule.jpg',
      metascore: '',
      platforms: { windows: true, mac: false, linux: false },
    },
    { type: 'sub', name: 'Hades Bundle', id: 999 },
  ],
};

export const hadesDetails = {
  '1145360': {
    success: true,
    data: {
      type: 'game',
      name: 'Hades',
      steam_appid: 1145360,
      is_free: false,
      short_description: 'Defy the god of the dead &amp; hack out of the Underworld.<br>',
      header_image: 'https://example.test/1145360/header.jpg',
      developers: ['Supergiant Games'],
      publishers: ['Supergiant Games'],
      price_overview: {
        currency: 'USD',
        initial: 2499,
        final: 1249,
        discount_percent: 50,
        initial_formatted: '$24.99',
        final_formatted: '$12.49',
      },
      platforms: { windows: true, mac: true, linux: false },
      metacritic: { score: 93, url: 'https://example.test/metacritic' },
      categories: [{ id: 2, description: 'Single-player' }],
      genres: [
        { id: '1', description: 'Action' },
        { id: '23', description: 'Indie' },
      ],
      screenshots: [{ id: 0, path_thumbnail: 'https://example.test/s.600.jpg', path_full: 'https://example.test/s.1920.jpg' }],
      recommendations: { total: 280000 },
      release_date: { coming_soon: false, date: 'Sep 17, 2020' },
    },
  },
};
