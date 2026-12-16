import { HttpError, upstreamError } from '../lib/errors';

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
    throw upstreamError(`Steam request ${reason}`);
  }

  if (res.status === 429) {
    throw new HttpError(429, 'rate_limited', 'Steam rate limit reached, try again shortly');
  }
  if (res.status === 401 || res.status === 403) {
    throw upstreamError('Steam rejected the request (check STEAM_API_KEY)');
  }
  if (!res.ok) {
    // Includes 3xx: Steam redirects to the store homepage instead of returning an error.
    throw upstreamError(`Steam responded with HTTP ${res.status}`);
  }

  try {
    return (await res.json()) as T;
  } catch {
    throw upstreamError('Steam returned a malformed response');
  }
}
