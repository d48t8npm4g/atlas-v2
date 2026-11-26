import { jest } from '@jest/globals';
import type { Request, Response } from 'express';
import { AUTH_COOKIE_NAME } from '../auth/auth-cookie.js';
import { createTrustedOriginMiddleware } from './trusted-origin.js';

const ALLOWED_ORIGINS = new Set(['https://atlas.example.test']);

function invokeMiddleware(options: {
  method: string;
  path: string;
  origin?: string;
  token?: string;
}) {
  const request = {
    method: options.method,
    path: options.path,
    cookies: options.token ? { [AUTH_COOKIE_NAME]: options.token } : {},
    get: (header: string) =>
      header.toLowerCase() === 'origin' ? options.origin : undefined,
  } as unknown as Request;
  const json = jest.fn();
  const status = jest.fn(function (this: Response) {
    return this;
  });
  const response = { status, json } as unknown as Response;
  const next = jest.fn<() => void>();

  createTrustedOriginMiddleware(ALLOWED_ORIGINS)(request, response, next);

  return { json, next, status };
}

describe('trusted origin middleware', () => {
  it('requires an allowed Origin for login even without an existing session', () => {
    const result = invokeMiddleware({ method: 'POST', path: '/auth/login' });

    expect(result.status).toHaveBeenCalledWith(403);
    expect(result.json).toHaveBeenCalledWith({
      message: 'Untrusted request origin.',
    });
    expect(result.next).not.toHaveBeenCalled();
  });

  it('rejects mutations from an untrusted origin even when no session exists', () => {
    const result = invokeMiddleware({
      method: 'POST',
      path: '/auth/password-reset/request',
      origin: 'https://attacker.example.test',
    });

    expect(result.status).toHaveBeenCalledWith(403);
    expect(result.next).not.toHaveBeenCalled();
  });

  it.each([
    'https://atlas.example.test/path',
    'https://user@atlas.example.test',
    'null',
  ])('rejects a non-canonical Origin value: %s', (origin) => {
    const result = invokeMiddleware({
      method: 'POST',
      path: '/auth/password-reset/request',
      origin,
    });

    expect(result.status).toHaveBeenCalledWith(403);
    expect(result.next).not.toHaveBeenCalled();
  });

  it('requires Origin on authenticated state-changing requests', () => {
    const result = invokeMiddleware({
      method: 'PATCH',
      path: '/auth/me/password',
      token: 'present-cookie',
    });

    expect(result.status).toHaveBeenCalledWith(403);
    expect(result.next).not.toHaveBeenCalled();
  });

  it('allows an authenticated mutation from the configured origin', () => {
    const result = invokeMiddleware({
      method: 'PATCH',
      path: '/auth/me/password',
      origin: 'https://atlas.example.test',
      token: 'present-cookie',
    });

    expect(result.next).toHaveBeenCalledTimes(1);
    expect(result.status).not.toHaveBeenCalled();
  });

  it('allows an unauthenticated reset request without Origin', () => {
    const result = invokeMiddleware({
      method: 'POST',
      path: '/auth/password-reset/request',
    });

    expect(result.next).toHaveBeenCalledTimes(1);
    expect(result.status).not.toHaveBeenCalled();
  });

  it('does not apply mutation Origin requirements to reads or preflight', () => {
    for (const method of ['GET', 'HEAD', 'OPTIONS']) {
      const result = invokeMiddleware({
        method,
        path: '/raw-materials',
        token: 'present-cookie',
      });

      expect(result.next).toHaveBeenCalledTimes(1);
      expect(result.status).not.toHaveBeenCalled();
    }
  });
});
