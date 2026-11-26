import { NextResponse, type NextRequest } from "next/server";

const CREDENTIAL_QUERY_KEYS = new Set(["email", "password"]);

export function proxy(request: NextRequest) {
  const url = request.nextUrl.clone();
  let credentialsRemoved = false;

  for (const key of [...url.searchParams.keys()]) {
    if (!CREDENTIAL_QUERY_KEYS.has(key.toLowerCase())) continue;
    url.searchParams.delete(key);
    credentialsRemoved = true;
  }

  return credentialsRemoved
    ? NextResponse.redirect(url)
    : NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
