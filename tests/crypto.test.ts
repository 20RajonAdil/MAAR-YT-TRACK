import { describe, expect, it } from 'vitest';
import { decryptSecret, encryptSecret, signState, toB64, verifyState } from '../supabase/functions/_shared/crypto.ts';

const key = toB64(crypto.getRandomValues(new Uint8Array(32)));
const otherKey = toB64(crypto.getRandomValues(new Uint8Array(32)));

describe('token encryption (AES-256-GCM)', () => {
  it('round-trips a secret', async () => {
    const ct = await encryptSecret('1//refresh-token', key);
    expect(ct.startsWith('v1.')).toBe(true);
    expect(ct).not.toContain('refresh-token');
    expect(await decryptSecret(ct, key)).toBe('1//refresh-token');
  });
  it('uses a fresh IV each time', async () => {
    expect(await encryptSecret('x', key)).not.toBe(await encryptSecret('x', key));
  });
  it('rejects the wrong key', async () => {
    const ct = await encryptSecret('secret', key);
    await expect(decryptSecret(ct, otherKey)).rejects.toThrow();
  });
  it('rejects tampered ciphertext', async () => {
    const [v, iv, body] = (await encryptSecret('secret', key)).split('.');
    const flipped = (body[0] === 'A' ? 'B' : 'A') + body.slice(1);
    await expect(decryptSecret(`${v}.${iv}.${flipped}`, key)).rejects.toThrow();
  });
  it('rejects keys that are not 32 bytes', async () => {
    await expect(encryptSecret('x', toB64(new Uint8Array(16)))).rejects.toThrow(/32/);
  });
  it('rejects unknown formats', async () => {
    await expect(decryptSecret('v2.a.b', key)).rejects.toThrow();
  });
});

describe('OAuth state signing', () => {
  const secret = 'state-secret';
  const now = 1_700_000_000_000;
  const payload = { uid: 'user-1', exp: now + 600_000, nonce: 'n' };

  it('verifies a valid state', async () => {
    expect(await verifyState(await signState(payload, secret), secret, now)).toEqual(payload);
  });
  it('rejects a different secret', async () => {
    expect(await verifyState(await signState(payload, secret), 'other', now)).toBeNull();
  });
  it('rejects an expired state', async () => {
    expect(await verifyState(await signState(payload, secret), secret, now + 700_000)).toBeNull();
  });
  it('rejects a tampered payload (cannot swap the user id)', async () => {
    const [, sig] = (await signState(payload, secret)).split('.');
    const forged = btoa(JSON.stringify({ ...payload, uid: 'attacker' })).replace(/=+$/, '');
    expect(await verifyState(`${forged}.${sig}`, secret, now)).toBeNull();
  });
  it('rejects garbage', async () => {
    for (const bad of ['', 'abc', 'a.b', '...']) expect(await verifyState(bad, secret, now)).toBeNull();
  });
});
