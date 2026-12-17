import { steamRateLimited, steamUnavailable } from '../lib/errors';

const TIMEOUT_MS = 8000;

/** GETs a Steam URL and parses JSON, turning network and status failures into HttpErrors. */
export async function getJson<T>(url: URL): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      headers: { Accept: 'application/json', 'User-Agent': 'Steamlo/0.1' },
      redirect: 'manual',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    const reason = err instanceof Error && err.name === 'TimeoutError' ? 'timed out' : 'failed';
    throw steamUnavailable(`request ${reason}: ${url.pathname}`);
  }

  if (res.status === 429) {
    throw steamRateLimited();
  }
  if (res.status === 401 || res.status === 403) {
    throw steamUnavailable(`rejected (HTTP ${res.status}), check STEAM_API_KEY`);
  }
  if (!res.ok) {
    // Includes 3xx: Steam redirects to the store homepage instead of returning an error.
    throw steamUnavailable(`HTTP ${res.status} from ${url.pathname}`);
  }

  try {
    return (await res.json()) as T;
  } catch {
    throw steamUnavailable(`malformed JSON from ${url.pathname}`);
  }
}
