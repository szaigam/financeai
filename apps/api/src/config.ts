function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required`);
  return value;
}

export const config = {
  get port() {
    return Number(process.env.API_PORT ?? 4000);
  },
  get host() {
    return process.env.API_HOST ?? '127.0.0.1';
  },
  get mysqlUrl() {
    return required('MYSQL_URL');
  },
  get jwtSecret() {
    return required('JWT_SECRET');
  },
  get calcUrl() {
    return process.env.CALC_URL ?? 'http://127.0.0.1:8001';
  },
  get calcSecret() {
    return required('CALC_SHARED_SECRET');
  },
  /**
   * Keys for secrets stored in the database (authenticator secrets, connector and sign-in credentials), separate from
   * JWT_SECRET so either can be rotated alone. Each is 64 hex characters. The current key seals; previous keys still
   * open what they sealed until `npm run keys:rotate` has re-sealed everything. Required in production.
   */
  get dataKeys(): { current: Buffer | null; previous: Buffer[] } {
    const parse = (value: string, name: string) => {
      if (!/^[0-9a-fA-F]{64}$/.test(value)) throw new Error(`${name} must be 64 hex characters (openssl rand -hex 32)`);
      return Buffer.from(value, 'hex');
    };
    const current = process.env.DATA_ENCRYPTION_KEY ? parse(process.env.DATA_ENCRYPTION_KEY, 'DATA_ENCRYPTION_KEY') : null;
    if (!current && this.isProduction) throw new Error('DATA_ENCRYPTION_KEY is required in production');
    const previous = (process.env.DATA_ENCRYPTION_KEYS_PREVIOUS ?? '').split(',').map((k) => k.trim()).filter(Boolean)
      .map((k) => parse(k, 'DATA_ENCRYPTION_KEYS_PREVIOUS'));
    return { current, previous };
  },
  get isProduction() {
    return process.env.NODE_ENV === 'production';
  },
  /** A fixed Super Admin authenticator code for local development only. Refused in production. */
  get devOperatorCode(): string | null {
    const code = process.env.OPERATOR_DEV_CODE;
    if (!code) return null;
    if (this.isProduction) throw new Error('OPERATOR_DEV_CODE must not be set in production');
    if (!/^\d{6}$/.test(code)) throw new Error('OPERATOR_DEV_CODE must be six digits');
    return code;
  },
};
