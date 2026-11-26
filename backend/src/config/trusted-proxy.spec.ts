import { parseTrustedProxySetting } from './trusted-proxy.js';

describe('parseTrustedProxySetting', () => {
  it.each([undefined, '', '  ', 'false', ' FALSE '])(
    'disables proxy trust for %s',
    (value) => {
      expect(parseTrustedProxySetting(value)).toBe(false);
    },
  );

  it.each([
    ['0', 0],
    ['1', 1],
    [' 2 ', 2],
  ])('accepts a non-negative hop count (%s)', (value, expected) => {
    expect(parseTrustedProxySetting(value)).toBe(expected);
  });

  it('accepts an explicit proxy address or subnet list', () => {
    expect(parseTrustedProxySetting('10.0.0.0/8, 192.168.1.10')).toBe(
      '10.0.0.0/8, 192.168.1.10',
    );
  });

  it.each(['true', '*', 'all', '10.0.0.0/0', '10.0.0.0/00'])(
    'rejects trust-all settings: %s',
    (value) => {
      expect(() => parseTrustedProxySetting(value)).toThrow(
        'TRUST_PROXY must not trust every peer.',
      );
    },
  );

  it.each(['-1', '+1', '1.5'])(
    'rejects non-integer hop counts: %s',
    (value) => {
      expect(() => parseTrustedProxySetting(value)).toThrow(
        'TRUST_PROXY hop count must be a non-negative integer.',
      );
    },
  );

  it('rejects unsafe integers and empty proxy entries', () => {
    expect(() => parseTrustedProxySetting('9007199254740992')).toThrow(
      'TRUST_PROXY hop count must be a safe integer.',
    );
    expect(() => parseTrustedProxySetting('10.0.0.1,')).toThrow(
      'TRUST_PROXY must not trust every peer.',
    );
  });
});
