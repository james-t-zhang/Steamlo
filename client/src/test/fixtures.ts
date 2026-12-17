import type { AuthUser } from '@steamlo/shared'

/** A signed-in user for component tests; override what the test is about. */
export function testUser(overrides: Partial<AuthUser> = {}): AuthUser {
  return {
    id: 'u1',
    email: 'player@example.com',
    firstName: null,
    lastName: null,
    displayName: null,
    avatarUrl: null,
    hasPassword: true,
    hasGoogle: false,
    hasSteam: true,
    hasDiscord: false,
    steamId: '76561197960287930',
    emailVerified: true,
    createdAt: '2026-12-17T00:00:00.000Z',
    onboardingDone: true,
    rankSetupPending: false,
    skipRankConfirmation: false,
    ...overrides,
  }
}
