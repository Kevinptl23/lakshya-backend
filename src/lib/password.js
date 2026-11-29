import argon2 from 'argon2';

// argon2id with OWASP-recommended settings
const OPTIONS = { type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 };

export const hashPassword = (plain) => argon2.hash(plain, OPTIONS);

export async function verifyPassword(hash, plain) {
  if (!hash) return false;
  try {
    return await argon2.verify(hash, plain);
  } catch {
    return false;
  }
}

// Used when the account does not exist, so a wrong email takes as long as a wrong password
// (stops attackers from finding valid emails by timing the response).
let dummyHash;
export async function fakeVerify(plain) {
  dummyHash ??= await hashPassword('dummy-password-for-timing');
  await verifyPassword(dummyHash, plain);
  return false;
}
