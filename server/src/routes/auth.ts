import type {
  ApiError,
  AuthProviders,
  AuthSession,
  AuthUser,
  EmailCodeRequest,
  EmailCodeVerifyRequest,
  OAuthProvider,
  OAuthRequestBodies,
  SetPasswordRequest,
  SignInRequest,
  SignUpRequest,
  VerificationRequired,
} from '@steamlo/shared';
import { Router, type Request } from 'express';
import { rateLimit } from 'express-rate-limit';
import { currentAuth, requireAuth } from '../auth/middleware';
import { toAuthUser, type AuthService } from '../auth/service';

/** Request bodies are untrusted: every field is validated by the service. */
function body<T>(req: Request): Partial<Record<keyof T, unknown>> {
  return (req.body && typeof req.body === 'object' ? req.body : {}) as Partial<Record<keyof T, unknown>>;
}

const OAUTH_PROVIDERS: readonly OAuthProvider[] = ['google', 'steam', 'discord'];

export function authRouter(auth: AuthService, rateLimitPerWindow: number, providers: AuthProviders) {
  const router = Router();

  // Slows password guessing and code spamming from a single IP.
  const limiter = rateLimit({
    windowMs: 15 * 60_000,
    limit: rateLimitPerWindow,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, res) => {
      res.status(429).json({
        error: { code: 'too_many_requests', message: 'Too many attempts. Try again in a few minutes.' },
      } satisfies ApiError);
    },
  });

  // GET /api/auth/providers -> which sign-in buttons to show
  router.get('/providers', (_req, res) => {
    res.json(providers satisfies AuthProviders);
  });

  // POST /api/auth/signup { email, password } -> 202, emails a verification code
  router.post('/signup', limiter, async (req, res) => {
    const { email, password } = body<SignUpRequest>(req);
    res.status(202).json((await auth.signUp(email, password)) satisfies VerificationRequired);
  });

  // POST /api/auth/signin { email, password } -> 200 session, or 202 if the email still needs verifying
  router.post('/signin', limiter, async (req, res) => {
    const { email, password } = body<SignInRequest>(req);
    const result = await auth.signInWithPassword(email, password);
    res.status('verificationRequired' in result ? 202 : 200).json(result satisfies AuthSession | VerificationRequired);
  });

  // POST /api/auth/google { idToken }
  // POST /api/auth/steam { params }          openid.* parameters from Steam's redirect
  // POST /api/auth/discord { code, redirectUri }
  for (const provider of OAUTH_PROVIDERS) {
    router.post(`/${provider}`, limiter, async (req, res) => {
      res.json((await auth.signInWith(provider, body<OAuthRequestBodies[typeof provider]>(req))) satisfies AuthSession);
    });
  }

  // POST /api/auth/code { email } -> emails a 6-digit code
  router.post('/code', limiter, async (req, res) => {
    await auth.requestEmailCode(body<EmailCodeRequest>(req).email);
    res.status(202).json({ ok: true });
  });

  // POST /api/auth/code/verify { email, code }
  router.post('/code/verify', limiter, async (req, res) => {
    const { email, code } = body<EmailCodeVerifyRequest>(req);
    res.json((await auth.verifyEmailCode(email, code)) satisfies AuthSession);
  });

  // Everything below needs a signed-in user.
  router.use(requireAuth(auth));

  // GET /api/auth/me
  router.get('/me', (_req, res) => {
    res.json(toAuthUser(currentAuth(res).user) satisfies AuthUser);
  });

  // PATCH /api/auth/me { onboardingDone?, rankSetupPending?, skipRankConfirmation? }
  router.patch('/me', async (req, res) => {
    res.json((await auth.updatePreferences(currentAuth(res).user, req.body)) satisfies AuthUser);
  });

  // POST /api/auth/signout
  router.post('/signout', async (_req, res) => {
    await auth.signOut(currentAuth(res).sessionId);
    res.status(204).end();
  });

  // POST /api/auth/{google,steam,discord}/link, same bodies as sign-in -> updated user
  for (const provider of OAUTH_PROVIDERS) {
    router.post(`/${provider}/link`, limiter, async (req, res) => {
      const user = await auth.linkProvider(currentAuth(res).user, provider, body<OAuthRequestBodies[typeof provider]>(req));
      res.json(user satisfies AuthUser);
    });
  }

  // PUT /api/auth/password { currentPassword?, newPassword }
  router.put('/password', limiter, async (req, res) => {
    const { user, sessionId } = currentAuth(res);
    const { currentPassword, newPassword } = body<SetPasswordRequest>(req);
    res.json((await auth.setPassword(user, sessionId, currentPassword, newPassword)) satisfies AuthUser);
  });

  return router;
}
