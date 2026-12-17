/** An error that maps directly to an HTTP response. */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'HttpError';
  }
}

export const badRequest = (message: string) => new HttpError(400, 'bad_request', message);
export const notFound = (message: string) => new HttpError(404, 'not_found', message);
export const upstreamError = (message: string) => new HttpError(502, 'steam_unavailable', message);

const STEAM_DOWN = "Steam isn't responding right now. Try again in a moment.";

/** Steam failed: log what went wrong for us, tell the user what to do. */
export function steamUnavailable(detail: string): HttpError {
  console.warn(`[steam] ${detail}`);
  return upstreamError(STEAM_DOWN);
}

export const steamRateLimited = () =>
  new HttpError(429, 'rate_limited', 'Steam is busy right now. Wait a minute, then try again.');
export const notConfigured = (message: string) => new HttpError(503, 'not_configured', message);
