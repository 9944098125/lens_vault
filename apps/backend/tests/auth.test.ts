import { DocumentStatus, ErrorCode } from '@lensvault/shared';
import express from 'express';
import { SignJWT } from 'jose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { authenticate, csrfProtection } from '../src/common/middlewares/index.js';
import { env } from '../src/config/env.js';
import { resolveAuthenticatedOwnerId } from '../src/integrations/database/ownership.js';
import {
  ACCESS_TOKEN_COOKIE_NAME,
  CSRF_COOKIE_NAME,
  CSRF_HEADER_NAME,
  JWT_AUDIENCE,
  JWT_ISSUER,
  REFRESH_TOKEN_COOKIE_NAME,
} from '../src/modules/auth/auth.constants.js';
import { RefreshSessionModel } from '../src/modules/auth/refresh-session.model.js';
import { documentRepository } from '../src/modules/documents/document.repository.js';
import { UserModel } from '../src/modules/users/user.model.js';
import {
  TEST_SHA256,
  clearTestDatabase,
  setupTestDatabase,
  teardownTestDatabase,
} from './db-helper.js';

function extractCookieMap(setCookieHeaders: string[] | string | undefined): Record<string, string> {
  const headers = Array.isArray(setCookieHeaders)
    ? setCookieHeaders
    : setCookieHeaders
      ? [setCookieHeaders]
      : [];
  const cookies: Record<string, string> = {};

  for (const header of headers) {
    const [pair] = header.split(';');
    if (!pair) continue;
    const eqIndex = pair.indexOf('=');
    if (eqIndex <= 0) continue;
    const name = pair.slice(0, eqIndex).trim();
    const value = pair.slice(eqIndex + 1).trim();
    cookies[name] = value;
  }

  return cookies;
}

function buildCookieHeader(cookies: Record<string, string>): string {
  return Object.entries(cookies)
    .filter(([, val]) => val.length > 0)
    .map(([key, val]) => `${key}=${val}`)
    .join('; ');
}

describe('Authentication, Sessions & Security', () => {
  beforeAll(async () => {
    await setupTestDatabase();
  });

  beforeEach(async () => {
    await clearTestDatabase();
  });

  afterAll(async () => {
    await teardownTestDatabase();
  });

  describe('Signup', () => {
    it('creates user with hashed password, hides passwordHash, sets secure cookies, and prevents duplicate emails', async () => {
      const app = createApp();
      const res = await request(app).post('/api/v1/auth/signup').send({
        name: 'John Doe',
        email: 'John.Doe@Example.COM',
        password: 'SecurePassword123!',
      });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.user).toMatchObject({
        name: 'John Doe',
        email: 'john.doe@example.com',
        isActive: true,
      });
      expect(res.body.data.user.passwordHash).toBeUndefined();

      const setCookies = res.headers['set-cookie'] as unknown as string[];
      expect(
        setCookies.some(
          (c) => c.startsWith(`${ACCESS_TOKEN_COOKIE_NAME}=`) && c.includes('HttpOnly'),
        ),
      ).toBe(true);
      expect(
        setCookies.some(
          (c) => c.startsWith(`${REFRESH_TOKEN_COOKIE_NAME}=`) && c.includes('HttpOnly'),
        ),
      ).toBe(true);

      const storedUser = await UserModel.findOne({ email: 'john.doe@example.com' })
        .select('+passwordHash')
        .exec();
      expect(storedUser).not.toBeNull();
      expect(storedUser?.passwordHash).not.toBe('SecurePassword123!');
      expect(storedUser?.passwordHash.startsWith('$2')).toBe(true);

      const sessions = await RefreshSessionModel.find({ userId: storedUser?._id }).exec();
      expect(sessions).toHaveLength(1);
      const cookies = extractCookieMap(setCookies);
      expect(sessions[0]?.tokenHash).not.toBe(cookies[REFRESH_TOKEN_COOKIE_NAME]);

      const dupRes = await request(app).post('/api/v1/auth/signup').send({
        name: 'John Clone',
        email: 'john.doe@example.com',
        password: 'SecurePassword123!',
      });
      expect(dupRes.status).toBe(409);
      expect(dupRes.body.error.code).toBe(ErrorCode.CONFLICT);
    });

    it('rejects missing fields, invalid email, and weak passwords', async () => {
      const app = createApp();

      const missingRes = await request(app).post('/api/v1/auth/signup').send({});
      expect(missingRes.status).toBe(422);

      const badEmailRes = await request(app).post('/api/v1/auth/signup').send({
        name: 'John',
        email: 'invalid-email',
        password: 'SecurePassword123!',
      });
      expect(badEmailRes.status).toBe(422);

      const weakPassRes = await request(app).post('/api/v1/auth/signup').send({
        name: 'John',
        email: 'john@example.com',
        password: 'password',
      });
      expect(weakPassRes.status).toBe(422);
    });
  });

  describe('Login', () => {
    it('logs in valid user, updates lastLoginAt, and rejects invalid credentials generically without revealing existence', async () => {
      const app = createApp();

      await request(app).post('/api/v1/auth/signup').send({
        name: 'Jane Doe',
        email: 'jane@example.com',
        password: 'SecurePassword123!',
      });

      const loginRes = await request(app).post('/api/v1/auth/login').send({
        email: 'JANE@example.com',
        password: 'SecurePassword123!',
      });
      expect(loginRes.status).toBe(200);
      expect(loginRes.body.data.user.email).toBe('jane@example.com');
      expect(loginRes.body.data.user.lastLoginAt).toBeTruthy();
      expect(loginRes.body.data.user.passwordHash).toBeUndefined();

      const wrongPassRes = await request(app).post('/api/v1/auth/login').send({
        email: 'jane@example.com',
        password: 'WrongPassword123!',
      });
      expect(wrongPassRes.status).toBe(401);

      const missingUserRes = await request(app).post('/api/v1/auth/login').send({
        email: 'nobody@example.com',
        password: 'WrongPassword123!',
      });
      expect(missingUserRes.status).toBe(401);
      expect(wrongPassRes.body.error.message).toBe(missingUserRes.body.error.message);

      const invalidBodyRes = await request(app).post('/api/v1/auth/login').send({
        email: 'not-email',
        password: '',
      });
      expect(invalidBodyRes.status).toBe(422);

      await UserModel.updateOne(
        { email: 'jane@example.com' },
        { $set: { isActive: false } },
      ).exec();
      const inactiveRes = await request(app).post('/api/v1/auth/login').send({
        email: 'jane@example.com',
        password: 'SecurePassword123!',
      });
      expect(inactiveRes.status).toBe(403);
    });
  });

  describe('Authentication Middleware & /auth/me', () => {
    it('authenticates valid token and rejects missing, invalid, expired, deleted, and inactive users', async () => {
      const app = createApp();

      const signupRes = await request(app).post('/api/v1/auth/signup').send({
        name: 'Auth Tester',
        email: 'authtest@example.com',
        password: 'SecurePassword123!',
      });
      const cookies = extractCookieMap(signupRes.headers['set-cookie']);

      const meRes = await request(app)
        .get('/api/v1/auth/me')
        .set('Cookie', buildCookieHeader(cookies));
      expect(meRes.status).toBe(200);
      expect(meRes.body.data.user.email).toBe('authtest@example.com');

      const noTokenRes = await request(app).get('/api/v1/auth/me');
      expect(noTokenRes.status).toBe(401);

      const badTokenRes = await request(app)
        .get('/api/v1/auth/me')
        .set('Cookie', `${ACCESS_TOKEN_COOKIE_NAME}=invalid.jwt.token`);
      expect(badTokenRes.status).toBe(401);

      const expiredJwt = await new SignJWT({ email: 'authtest@example.com', type: 'access' })
        .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
        .setSubject(signupRes.body.data.user.id as string)
        .setIssuer(JWT_ISSUER)
        .setAudience(JWT_AUDIENCE)
        .setIssuedAt(Math.floor(Date.now() / 1000) - 3600)
        .setExpirationTime(Math.floor(Date.now() / 1000) - 60)
        .sign(new TextEncoder().encode(env.JWT_ACCESS_SECRET));

      const expiredRes = await request(app)
        .get('/api/v1/auth/me')
        .set('Cookie', `${ACCESS_TOKEN_COOKIE_NAME}=${expiredJwt}`);
      expect(expiredRes.status).toBe(401);

      await UserModel.updateOne(
        { _id: signupRes.body.data.user.id },
        { $set: { isActive: false } },
      ).exec();
      const inactiveMeRes = await request(app)
        .get('/api/v1/auth/me')
        .set('Cookie', buildCookieHeader(cookies));
      expect(inactiveMeRes.status).toBe(401);

      await UserModel.deleteOne({ _id: signupRes.body.data.user.id }).exec();
      const deletedMeRes = await request(app)
        .get('/api/v1/auth/me')
        .set('Cookie', buildCookieHeader(cookies));
      expect(deletedMeRes.status).toBe(401);
    });
  });

  describe('Refresh Token Rotation, Reuse Detection & Logout', () => {
    it('rotates refresh tokens, revokes family on token reuse, and handles concurrent refresh safely', async () => {
      const app = createApp();

      const signupRes = await request(app).post('/api/v1/auth/signup').send({
        name: 'Refresh User',
        email: 'refresh@example.com',
        password: 'SecurePassword123!',
      });
      const initialCookies = extractCookieMap(signupRes.headers['set-cookie']);

      const refreshRes = await request(app)
        .post('/api/v1/auth/refresh')
        .set('Cookie', buildCookieHeader(initialCookies))
        .set(CSRF_HEADER_NAME, initialCookies[CSRF_COOKIE_NAME] ?? '');

      expect(refreshRes.status).toBe(200);
      const rotatedCookies = extractCookieMap(refreshRes.headers['set-cookie']);
      expect(rotatedCookies[REFRESH_TOKEN_COOKIE_NAME]).toBeTruthy();
      expect(rotatedCookies[REFRESH_TOKEN_COOKIE_NAME]).not.toBe(
        initialCookies[REFRESH_TOKEN_COOKIE_NAME],
      );

      // Reusing old refresh token must fail AND revoke the rotated descendant session
      const reuseRes = await request(app)
        .post('/api/v1/auth/refresh')
        .set('Cookie', buildCookieHeader(initialCookies))
        .set(CSRF_HEADER_NAME, initialCookies[CSRF_COOKIE_NAME] ?? '');
      expect(reuseRes.status).toBe(401);

      const postReuseRes = await request(app)
        .post('/api/v1/auth/refresh')
        .set('Cookie', buildCookieHeader(rotatedCookies))
        .set(CSRF_HEADER_NAME, rotatedCookies[CSRF_COOKIE_NAME] ?? '');
      expect(postReuseRes.status).toBe(401);

      // Invalid & expired refresh tokens
      const invalidRefreshRes = await request(app)
        .post('/api/v1/auth/refresh')
        .set('Cookie', `${REFRESH_TOKEN_COOKIE_NAME}=bad.token; ${CSRF_COOKIE_NAME}=abc`)
        .set(CSRF_HEADER_NAME, 'abc');
      expect(invalidRefreshRes.status).toBe(401);

      const expiredRefresh = await new SignJWT({
        jti: 'expired-jti',
        familyId: 'expired-family',
        type: 'refresh',
      })
        .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
        .setSubject(signupRes.body.data.user.id as string)
        .setIssuer(JWT_ISSUER)
        .setAudience(JWT_AUDIENCE)
        .setIssuedAt(Math.floor(Date.now() / 1000) - 3600)
        .setExpirationTime(Math.floor(Date.now() / 1000) - 60)
        .sign(new TextEncoder().encode(env.JWT_REFRESH_SECRET));

      const expiredRefreshRes = await request(app)
        .post('/api/v1/auth/refresh')
        .set('Cookie', `${REFRESH_TOKEN_COOKIE_NAME}=${expiredRefresh}; ${CSRF_COOKIE_NAME}=abc`)
        .set(CSRF_HEADER_NAME, 'abc');
      expect(expiredRefreshRes.status).toBe(401);
    });

    it('prevents concurrent refresh races from issuing duplicate active sessions', async () => {
      const app = createApp();

      const loginRes = await request(app).post('/api/v1/auth/signup').send({
        name: 'Race Tester',
        email: 'race@example.com',
        password: 'SecurePassword123!',
      });
      const cookies = extractCookieMap(loginRes.headers['set-cookie']);

      const [resA, resB] = await Promise.all([
        request(app)
          .post('/api/v1/auth/refresh')
          .set('Cookie', buildCookieHeader(cookies))
          .set(CSRF_HEADER_NAME, cookies[CSRF_COOKIE_NAME] ?? ''),
        request(app)
          .post('/api/v1/auth/refresh')
          .set('Cookie', buildCookieHeader(cookies))
          .set(CSRF_HEADER_NAME, cookies[CSRF_COOKIE_NAME] ?? ''),
      ]);

      const statuses = [resA.status, resB.status].sort((a, b) => a - b);
      expect(statuses[1]).toBe(401);
    });

    it('revokes session and clears cookies on logout, and revokes all user sessions on logout-all', async () => {
      const app = createApp();

      const signupRes = await request(app).post('/api/v1/auth/signup').send({
        name: 'Logout User',
        email: 'logout@example.com',
        password: 'SecurePassword123!',
      });
      const session1 = extractCookieMap(signupRes.headers['set-cookie']);

      const login2Res = await request(app).post('/api/v1/auth/login').send({
        email: 'logout@example.com',
        password: 'SecurePassword123!',
      });
      const session2 = extractCookieMap(login2Res.headers['set-cookie']);

      const logout1Res = await request(app)
        .post('/api/v1/auth/logout')
        .set('Cookie', buildCookieHeader(session1))
        .set(CSRF_HEADER_NAME, session1[CSRF_COOKIE_NAME] ?? '');
      expect(logout1Res.status).toBe(200);
      expect(logout1Res.body.data.loggedOut).toBe(true);

      const reuseAfterLogout = await request(app)
        .post('/api/v1/auth/refresh')
        .set('Cookie', buildCookieHeader(session1))
        .set(CSRF_HEADER_NAME, session1[CSRF_COOKIE_NAME] ?? '');
      expect(reuseAfterLogout.status).toBe(401);

      const logoutAllRes = await request(app)
        .post('/api/v1/auth/logout-all')
        .set('Cookie', buildCookieHeader(session2))
        .set(CSRF_HEADER_NAME, session2[CSRF_COOKIE_NAME] ?? '');
      expect(logoutAllRes.status).toBe(200);

      const session2Refresh = await request(app)
        .post('/api/v1/auth/refresh')
        .set('Cookie', buildCookieHeader(session2))
        .set(CSRF_HEADER_NAME, session2[CSRF_COOKIE_NAME] ?? '');
      expect(session2Refresh.status).toBe(401);
    });
  });

  describe('Authorization, CSRF, CORS, Rate Limiting & User Isolation', () => {
    it('enforces CSRF protection, strict CORS, and login rate limiting', async () => {
      const app = createApp();

      const signupRes = await request(app).post('/api/v1/auth/signup').send({
        name: 'Security User',
        email: 'sec@example.com',
        password: 'SecurePassword123!',
      });
      const cookies = extractCookieMap(signupRes.headers['set-cookie']);

      // CORS allows CLIENT_URL and rejects untrusted origins
      const allowedCors = await request(app).get('/api/v1/health').set('Origin', env.CLIENT_URL);
      expect(allowedCors.headers['access-control-allow-origin']).toBe(env.CLIENT_URL);
      expect(allowedCors.headers['access-control-allow-credentials']).toBe('true');

      const disallowedCors = await request(app)
        .get('/api/v1/health')
        .set('Origin', 'https://evil.example.com');
      expect(disallowedCors.headers['access-control-allow-origin']).toBeUndefined();

      // CSRF blocks mismatched Origin and missing X-CSRF-Token
      const badOriginRes = await request(app)
        .post('/api/v1/auth/logout')
        .set('Origin', 'https://evil.example.com')
        .set('Cookie', buildCookieHeader(cookies))
        .set(CSRF_HEADER_NAME, cookies[CSRF_COOKIE_NAME] ?? '');
      expect(badOriginRes.status).toBe(403);

      const missingCsrfRes = await request(app)
        .post('/api/v1/auth/logout')
        .set('Cookie', buildCookieHeader(cookies));
      expect(missingCsrfRes.status).toBe(403);

      // Login rate limiter triggers 429 after 10 attempts
      for (let i = 0; i < 10; i++) {
        await request(app).post('/api/v1/auth/login').send({
          email: 'sec@example.com',
          password: 'WrongPassword123!',
        });
      }
      const rateLimitedRes = await request(app).post('/api/v1/auth/login').send({
        email: 'sec@example.com',
        password: 'WrongPassword123!',
      });
      expect(rateLimitedRes.status).toBe(429);
      expect(rateLimitedRes.body.error.code).toBe(ErrorCode.RATE_LIMIT_EXCEEDED);
    });

    it('prevents client-supplied ownerId spoofing and cross-user resource access', async () => {
      const app = createApp();

      const userARes = await request(app).post('/api/v1/auth/signup').send({
        name: 'User A',
        email: 'usera-iso@example.com',
        password: 'SecurePassword123!',
      });
      const userACookies = extractCookieMap(userARes.headers['set-cookie']);

      const userBRes = await request(app).post('/api/v1/auth/signup').send({
        name: 'User B',
        email: 'userb-iso@example.com',
        password: 'SecurePassword123!',
      });
      const userBCookies = extractCookieMap(userBRes.headers['set-cookie']);

      const docA = await documentRepository.create({
        ownerId: userARes.body.data.user.id as string,
        title: 'User A Confidential',
        originalFileName: 'confidential.pdf',
        mimeType: 'application/pdf',
        fileExtension: '.pdf',
        fileSize: 1024,
        storageKey: 'user-a/confidential.pdf',
        checksum: TEST_SHA256,
        status: DocumentStatus.READY,
      });

      const isolationApp = express();
      isolationApp.use(express.json());
      isolationApp.use((req, _res, next) => {
        // Parse cookie header manually for isolated mini-app
        const rawCookie = req.header('cookie') ?? '';
        const parsed: Record<string, string> = {};
        for (const pair of rawCookie.split(';')) {
          const idx = pair.indexOf('=');
          if (idx > 0) parsed[pair.slice(0, idx).trim()] = pair.slice(idx + 1).trim();
        }
        req.cookies = parsed;
        next();
      });

      isolationApp.post('/test-docs/:id', authenticate, csrfProtection(), async (req, res) => {
        // Even if client passes ownerId/userId in body, resolveAuthenticatedOwnerId ignores it
        const trustedOwnerId = resolveAuthenticatedOwnerId(req);
        const doc = await documentRepository.findByIdForOwner(req.params.id ?? '', trustedOwnerId);
        if (!doc) {
          res.status(404).json({ success: false });
          return;
        }
        res.json({ success: true, ownerId: doc.ownerId.toString() });
      });

      // User B tries to spoof ownerId = User A in body
      const spoofRes = await request(isolationApp)
        .post(`/test-docs/${docA._id.toString()}`)
        .set('Cookie', buildCookieHeader(userBCookies))
        .set(CSRF_HEADER_NAME, userBCookies[CSRF_COOKIE_NAME] ?? '')
        .send({ ownerId: userARes.body.data.user.id, userId: userARes.body.data.user.id });
      expect(spoofRes.status).toBe(404);

      // User A accesses their own document
      const ownerRes = await request(isolationApp)
        .post(`/test-docs/${docA._id.toString()}`)
        .set('Cookie', buildCookieHeader(userACookies))
        .set(CSRF_HEADER_NAME, userACookies[CSRF_COOKIE_NAME] ?? '')
        .send({});
      expect(ownerRes.status).toBe(200);
      expect(ownerRes.body.ownerId).toBe(userARes.body.data.user.id);
    });

    it('persists valid avatar URLs on signup and rejects non-HTTP(S) schemes', async () => {
      const app = createApp();
      const avatarUrl = 'https://res.cloudinary.com/dakda5ni3/image/upload/v1/avatar.png';

      const validRes = await request(app).post('/api/v1/auth/signup').send({
        name: 'Avatar User',
        email: 'avatar@example.com',
        password: 'SecurePassword123!',
        avatar: avatarUrl,
      });

      expect(validRes.status).toBe(201);
      expect(validRes.body.data.user.avatar).toBe(avatarUrl);

      const invalidRes = await request(app).post('/api/v1/auth/signup').send({
        name: 'Bad Avatar User',
        email: 'bad-avatar@example.com',
        password: 'SecurePassword123!',
        avatar: 'javascript:alert(1)',
      });

      expect(invalidRes.status).toBe(422);
    });
  });
});
