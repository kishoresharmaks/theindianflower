import crypto from 'crypto';
import bcrypt from 'bcryptjs';

const ITOA64 = './0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

function encode64(input: Buffer, count: number): string {
  let output = '';
  let i = 0;
  do {
    let value = input[i++];
    output += ITOA64[value & 0x3f];
    if (i < count) value |= input[i] << 8;
    output += ITOA64[(value >> 6) & 0x3f];
    if (i++ >= count) break;
    if (i < count) value |= input[i] << 16;
    output += ITOA64[(value >> 12) & 0x3f];
    if (i++ >= count) break;
    output += ITOA64[(value >> 18) & 0x3f];
  } while (i < count);
  return output;
}

/**
 * Verifies legacy WordPress phpass ($P$ / $H$) hashes.
 */
function verifyPhpass(password: string, storedHash: string): boolean {
  if (storedHash.length !== 34) return false;
  const countLog2 = ITOA64.indexOf(storedHash[3]);
  if (countLog2 < 7 || countLog2 > 30) return false;
  const count = 1 << countLog2;
  const salt = storedHash.slice(4, 12);
  if (salt.length !== 8) return false;

  const passBuf = Buffer.from(password, 'utf8');
  let hash = crypto.createHash('md5').update(salt, 'utf8').update(passBuf).digest();
  for (let i = 0; i < count; i++) {
    hash = crypto.createHash('md5').update(hash).update(passBuf).digest();
  }
  const computed = storedHash.slice(0, 12) + encode64(hash, 16);
  const a = Buffer.from(computed, 'utf8');
  const b = Buffer.from(storedHash, 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/**
 * Verifies WordPress 6.8+ ($wp$2y$ / $wp$2a$ / $wp$2b$) password hashes.
 * WP 6.8 pre-hashes passwords with HMAC-SHA384 (key: "wp-sha384") and base64-encodes
 * the raw digest before passing it to bcrypt.
 */
async function verifyWp68Bcrypt(password: string, storedHash: string): Promise<boolean> {
  const bcryptHash = storedHash.slice(3).replace(/^\$2y\$/, '$2a$');
  const preHashed = crypto
    .createHmac('sha384', 'wp-sha384')
    .update(password, 'utf8')
    .digest('base64');
  return bcrypt.compare(preHashed, bcryptHash);
}

/**
 * Checks if a stored password hash is a legacy WordPress hash format.
 */
export function isWordPressHash(storedHash?: string | null): boolean {
  if (!storedHash) return false;
  return (
    storedHash.startsWith('$P$') ||
    storedHash.startsWith('$H$') ||
    storedHash.startsWith('$wp$2')
  );
}

/**
 * Verifies a plaintext password against either a standard bcryptjs hash
 * OR a legacy WordPress hash ($P$B / $H$ phpass or WP 6.8+ $wp$2y$).
 * Returns `{ match, needsRehash }`.
 */
export async function verifyPasswordWithWpFallback(
  password: string,
  storedHash?: string | null
): Promise<{ match: boolean; needsRehash: boolean }> {
  if (!storedHash || !password) {
    return { match: false, needsRehash: false };
  }

  if (storedHash.startsWith('$P$') || storedHash.startsWith('$H$')) {
    const match = verifyPhpass(password, storedHash);
    return { match, needsRehash: match };
  }

  if (storedHash.startsWith('$wp$2')) {
    const match = await verifyWp68Bcrypt(password, storedHash);
    return { match, needsRehash: match };
  }

  // Standard bcrypt / bcryptjs hash (including $2y$ if ever stored directly)
  const normalized = storedHash.replace(/^\$2y\$/, '$2a$');
  const match = await bcrypt.compare(password, normalized);
  return { match, needsRehash: storedHash.startsWith('$2y$') && match };
}
