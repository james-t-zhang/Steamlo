import { describe, expect, it } from 'vitest';
import { TtlCache } from '../src/lib/TtlCache';

function cacheWithClock(ttl: number, max?: number) {
  let now = 0;
  const cache = new TtlCache<string>(ttl, max, () => now);
  return { cache, tick: (ms: number) => (now += ms) };
}

describe('TtlCache', () => {
  it('expires entries after the ttl', () => {
    const { cache, tick } = cacheWithClock(100);
    cache.set('a', 'x');
    tick(99);
    expect(cache.get('a')).toBe('x');
    tick(1);
    expect(cache.get('a')).toBeUndefined();
  });

  it('evicts the oldest entry when full', () => {
    const { cache } = cacheWithClock(1000, 2);
    cache.set('a', '1');
    cache.set('b', '2');
    cache.set('c', '3');
    expect(cache.get('a')).toBeUndefined();
    expect(cache.get('b')).toBe('2');
    expect(cache.size).toBe(2);
  });

  it('does not cache failed loads', async () => {
    const { cache } = cacheWithClock(1000);
    await expect(cache.getOrLoad('a', () => Promise.reject(new Error('boom')))).rejects.toThrow('boom');
    expect(await cache.getOrLoad('a', async () => 'ok')).toBe('ok');
  });
});
