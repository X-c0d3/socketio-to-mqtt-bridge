import { randomBytes, scryptSync, timingSafeEqual } from 'crypto';

const LENGTH = 32;
export const MIN_PASSWORD_LENGTH = 8;

export const hashPassword = (password: string): string => {
  const salt = randomBytes(16);
  return `scrypt:${salt.toString('hex')}:${scryptSync(password, salt, LENGTH).toString('hex')}`;
};

export const isPassword = (password: string, stored: string): boolean => {
  const match = /^scrypt:([\da-f]{32}):([\da-f]{64})$/.exec(stored);
  return !!match && timingSafeEqual(scryptSync(password, Buffer.from(match[1], 'hex'), LENGTH), Buffer.from(match[2], 'hex'));
};
