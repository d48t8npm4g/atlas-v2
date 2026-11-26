import { jest } from '@jest/globals';

const sendMailMock = jest.fn<(message: unknown) => Promise<unknown>>();
const verifyMock = jest.fn<() => Promise<boolean>>();
const createTransportMock = jest.fn<
  () => { sendMail: typeof sendMailMock; verify: typeof verifyMock }
>(() => ({
  sendMail: sendMailMock,
  verify: verifyMock,
}));

jest.unstable_mockModule('nodemailer', () => ({
  default: { createTransport: createTransportMock },
}));

const { MailService } = await import('./mail.service.js');

const SMTP_ENV_KEYS = [
  'SMTP_HOST',
  'SMTP_PORT',
  'SMTP_SECURE',
  'SMTP_USER',
  'SMTP_PASS',
  'SMTP_FROM',
  'FRONTEND_BASE_URL',
  'NODE_ENV',
] as const;

const originalEnvironment = new Map(
  SMTP_ENV_KEYS.map((key) => [key, process.env[key]]),
);

function clearSmtpEnvironment(): void {
  for (const key of SMTP_ENV_KEYS) delete process.env[key];
}

function configureSmtp(): void {
  process.env.SMTP_HOST = 'smtp.example.test';
  process.env.SMTP_PORT = '465';
  process.env.SMTP_SECURE = 'false';
  process.env.SMTP_USER = 'atlas-test-user';
  process.env.SMTP_PASS = 'atlas-test-password';
  process.env.SMTP_FROM = 'Atlas <no-reply@example.test>';
  process.env.FRONTEND_BASE_URL = 'https://atlas.example.test';
  process.env.NODE_ENV = 'test';
}

describe('MailService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    sendMailMock.mockResolvedValue(undefined);
    verifyMock.mockResolvedValue(true);
    clearSmtpEnvironment();
  });

  afterAll(() => {
    for (const key of SMTP_ENV_KEYS) {
      const originalValue = originalEnvironment.get(key);
      if (originalValue === undefined) delete process.env[key];
      else process.env[key] = originalValue;
    }
  });

  it('does not send mail when SMTP is not configured', async () => {
    const service = new MailService();

    expect(service.isConfigured()).toBe(false);
    await expect(service.verifyConnection()).rejects.toThrow(
      'SMTP configuration is not available.',
    );
    await service.sendPasswordResetEmail(
      'operator@example.test',
      null,
      'test-token',
    );

    expect(createTransportMock).not.toHaveBeenCalled();
    expect(sendMailMock).not.toHaveBeenCalled();
  });

  it('verifies configured transport and escapes reset email content', async () => {
    configureSmtp();
    const service = new MailService();

    expect(service.isConfigured()).toBe(true);
    await service.verifyConnection();
    await service.sendPasswordResetEmail(
      'operator@example.test',
      '<img src=x onerror="alert(1)">&',
      'token&value="<unsafe>',
    );

    expect(createTransportMock).toHaveBeenCalledWith(
      expect.objectContaining({
        host: 'smtp.example.test',
        port: 465,
        secure: false,
        requireTLS: true,
        auth: {
          user: 'atlas-test-user',
          pass: 'atlas-test-password',
        },
      }),
    );
    expect(verifyMock).toHaveBeenCalledTimes(1);
    expect(sendMailMock).toHaveBeenCalledTimes(1);

    const mail = sendMailMock.mock.calls[0]?.[0] as {
      from: string;
      to: string;
      subject: string;
      text: string;
      html: string;
    };
    expect(mail.from).toBe('Atlas <no-reply@example.test>');
    expect(mail.to).toBe('operator@example.test');
    expect(mail.subject).toBe('Reset your Atlas password');
    expect(mail.html).toContain(
      '&lt;img src=x onerror=&quot;alert(1)&quot;&gt;&amp;',
    );
    expect(mail.html).not.toContain('<img src=x');
    expect(mail.html).toContain(
      'https://atlas.example.test/reset-password#token=token%26value%3D%22%3Cunsafe%3E',
    );
    expect(mail.text).toContain('Hello <img src=x onerror="alert(1)">&,');
  });

  it('rejects incomplete SMTP configuration before creating a transport', () => {
    configureSmtp();
    delete process.env.SMTP_USER;

    expect(() => new MailService()).toThrow(
      'SMTP configuration is incomplete or invalid.',
    );
    expect(createTransportMock).not.toHaveBeenCalled();
  });

  it('rejects invalid TLS mode and a frontend URL containing a path', () => {
    configureSmtp();
    process.env.SMTP_SECURE = 'sometimes';
    expect(() => new MailService()).toThrow(
      "SMTP_SECURE must be set to 'true' or 'false'.",
    );

    process.env.SMTP_SECURE = 'false';
    process.env.FRONTEND_BASE_URL = 'https://atlas.example.test/reset';
    expect(() => new MailService()).toThrow(
      'FRONTEND_BASE_URL must be an origin without a path, query, or fragment.',
    );
    expect(createTransportMock).not.toHaveBeenCalled();
  });
});
