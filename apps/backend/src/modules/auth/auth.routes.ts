import { Router, type Router as ExpressRouter } from 'express';
import { authenticate } from '../../common/middlewares/authenticate.js';
import { csrfProtection } from '../../common/middlewares/csrf.js';
import { validateRequest } from '../../common/middlewares/validate-request.js';
import { asyncHandler } from '../../common/utils/async-handler.js';
import {
  csrfTokenController,
  getMeController,
  loginController,
  logoutAllController,
  logoutController,
  refreshController,
  signupController,
} from './auth.controller.js';
import {
  createLoginRateLimiter,
  createRefreshRateLimiter,
  createSignupRateLimiter,
} from './auth.rate-limit.js';
import { loginRequestSchema, signupRequestSchema } from './auth.validator.js';

export function createAuthRouter(): ExpressRouter {
  const router = Router();

  const signupLimiter = createSignupRateLimiter();
  const loginLimiter = createLoginRateLimiter();
  const refreshLimiter = createRefreshRateLimiter();

  router.get('/csrf', csrfTokenController);

  router.post(
    '/signup',
    signupLimiter,
    csrfProtection({ requireDoubleSubmitWhenCookiePresent: false }),
    validateRequest({ body: signupRequestSchema }),
    asyncHandler(signupController),
  );

  router.post(
    '/login',
    loginLimiter,
    csrfProtection({ requireDoubleSubmitWhenCookiePresent: false }),
    validateRequest({ body: loginRequestSchema }),
    asyncHandler(loginController),
  );

  router.get('/me', authenticate, asyncHandler(getMeController));

  router.post(
    '/refresh',
    refreshLimiter,
    csrfProtection({ requireDoubleSubmitWhenCookiePresent: true }),
    asyncHandler(refreshController),
  );

  router.post(
    '/logout',
    csrfProtection({ requireDoubleSubmitWhenCookiePresent: true }),
    asyncHandler(logoutController),
  );

  router.post(
    '/logout-all',
    authenticate,
    csrfProtection({ requireDoubleSubmitWhenCookiePresent: true }),
    asyncHandler(logoutAllController),
  );

  return router;
}
