export function getSingleQueryValue(
  params: URLSearchParams,
  key: string,
): string | null {
  const values = params.getAll(key);
  return values.length === 1 ? values[0] : null;
}
