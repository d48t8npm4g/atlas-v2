import type { NextFunction, Request, Response } from 'express';
import { readAuthCookie } from '../auth/auth-cookie.js';
import { isAllowedOrigin } from './cors-origins.js';

export function createTrustedOriginMiddleware(allowedOrigins: Set<string>) {
  return (request: Request, response: Response, next: NextFunction): void => {
    const isMutation = !['GET', 'HEAD', 'OPTIONS'].includes(request.method);
    const isLogin = request.method === 'POST' && request.path === '/auth/login';
    const hasSession = readAuthCookie(request.cookies as unknown) !== null;

    if (!isMutation) {
      next();
      return;
    }

    const origin = request.get('origin');
    const requiresOrigin = isLogin || hasSession;
    if (
      (origin !== undefined && !isAllowedOrigin(origin, allowedOrigins)) ||
      (requiresOrigin && !origin)
    ) {
      response.status(403).json({ message: 'Untrusted request origin.' });
      return;
    }

    next();
  };
}
