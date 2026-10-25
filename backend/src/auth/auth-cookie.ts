import type { CookieOptions } from "express";

export const AUTH_COOKIE_NAME = "atlas_token";

const AUTH_COOKIE_MAX_AGE_MS = 8 * 60 * 60 * 1000;

export function getAuthCookieOptions(): CookieOptions {
  const isProd = process.env.NODE_ENV === "production";

  return {
    httpOnly: true,
    path: "/",
    sameSite: isProd ? "none" : "lax",
    secure: isProd,
  };
}

export function getLoginCookieOptions(): CookieOptions {
  return {
    ...getAuthCookieOptions(),
    maxAge: AUTH_COOKIE_MAX_AGE_MS,
  };
}
