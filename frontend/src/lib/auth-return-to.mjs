const DEFAULT_ROUTE = "/dashboard";

export function getSafeReturnTo(requestedRoute, currentOrigin) {
  if (
    typeof requestedRoute !== "string" ||
    !requestedRoute.startsWith("/") ||
    requestedRoute.startsWith("//") ||
    requestedRoute.includes("\\") ||
    /[\u0000-\u001f\u007f]/.test(requestedRoute)
  ) {
    return DEFAULT_ROUTE;
  }

  try {
    const origin = new URL(currentOrigin).origin;
    const destination = new URL(requestedRoute, origin);
    if (destination.origin !== origin) return DEFAULT_ROUTE;
    return `${destination.pathname}${destination.search}${destination.hash}`;
  } catch {
    return DEFAULT_ROUTE;
  }
}
