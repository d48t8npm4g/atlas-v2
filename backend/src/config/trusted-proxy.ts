const TRUST_ALL_PROXY_MESSAGE =
  'TRUST_PROXY must not trust every peer. Configure the exact proxy hop count or trusted proxy IP/subnet.';

export function parseTrustedProxySetting(
  value: string | undefined,
): number | string | false {
  const configuredSetting = value?.trim();
  if (!configuredSetting || configuredSetting.toLowerCase() === 'false') {
    return false;
  }

  if (configuredSetting.toLowerCase() === 'true') {
    throw new Error(TRUST_ALL_PROXY_MESSAGE);
  }

  if (/^[+-]?\d+(?:\.\d+)?$/.test(configuredSetting)) {
    if (!/^\d+$/.test(configuredSetting)) {
      throw new Error('TRUST_PROXY hop count must be a non-negative integer.');
    }

    const hopCount = Number(configuredSetting);
    if (!Number.isSafeInteger(hopCount)) {
      throw new Error('TRUST_PROXY hop count must be a safe integer.');
    }
    return hopCount;
  }

  const proxies = configuredSetting.split(',').map((proxy) => proxy.trim());
  if (
    proxies.some(
      (proxy) =>
        !proxy ||
        proxy === '*' ||
        proxy.toLowerCase() === 'all' ||
        /\/0+$/.test(proxy),
    )
  ) {
    throw new Error(TRUST_ALL_PROXY_MESSAGE);
  }

  return configuredSetting;
}
