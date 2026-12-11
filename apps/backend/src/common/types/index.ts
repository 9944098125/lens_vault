export interface AuthenticatedUserContext {
  id: string;
  email: string;
  name: string;
}

export interface LegacyAuthUserContext {
  userId: string;
  email: string;
  name: string;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      requestId?: string;
      validatedQuery?: unknown;
      user?: AuthenticatedUserContext;
      authUser?: LegacyAuthUserContext;
    }
  }
}

export {};
