import { vi } from 'vitest';

type Responder = (url: URL, init?: RequestInit) => { status?: number; body?: unknown } | undefined;

/**
 * Replaces global fetch. Unmatched URLs fail the test loudly instead of hitting Steam.
 * String bodies are sent as plain text, anything else as JSON.
 */
export function mockFetch(respond: Responder) {
  const fn = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : input);
    const reply = respond(url, init);
    if (!reply) throw new Error(`Unexpected fetch: ${url}`);
    const text = typeof reply.body === 'string';
    return new Response(text ? (reply.body as string) : JSON.stringify(reply.body ?? null), {
      status: reply.status ?? 200,
      headers: { 'Content-Type': text ? 'text/plain' : 'application/json' },
    });
  });
  vi.stubGlobal('fetch', fn);
  return fn;
}

export const isSearchUrl = (url: URL) => url.pathname === '/IStoreQueryService/SearchSuggestions/v1/';
export const isGetItemsUrl = (url: URL) => url.pathname === '/IStoreBrowseService/GetItems/v1/';
export const isAppDetailsUrl = (url: URL) => url.pathname === '/api/appdetails';

/** Shape of IStoreQueryService/SearchSuggestions (trimmed). */
export const hadesSearch = {
  response: {
    store_items: [
      {
        id: 1145360,
        type: 0,
        name: 'Hades',
        visible: true,
        assets: { asset_url_format: 'steam/apps/1145360/${FILENAME}?t=1', small_capsule: 'abc/capsule_231x87.jpg' },
        platforms: { windows: true, mac: true },
        reviews: {
          summary_filtered: { review_count: 280000, percent_positive: 98, review_score_label: 'Overwhelmingly Positive' },
        },
        best_purchase_option: { formatted_final_price: '$24.99' },
      },
      {
        id: 216150,
        type: 0,
        name: 'MapleStory',
        visible: true,
        is_free: true,
        platforms: { windows: true, steamos_linux: true },
      },
      { id: 2530380, type: 4, name: 'Hades DLC Pack', visible: true },
      { id: 999, type: 0, name: 'Hidden Game', visible: false },
    ],
  },
};

/** Shape of IStoreBrowseService/GetItems with include_reviews. */
export const hadesItems = {
  response: {
    store_items: [
      {
        id: 1145360,
        type: 0,
        reviews: {
          summary_filtered: { review_count: 280000, percent_positive: 98, review_score_label: 'Overwhelmingly Positive' },
        },
      },
    ],
  },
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
