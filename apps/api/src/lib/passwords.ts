const COMMON_PASSWORDS = new Set([
  '1234567890',
  '12345678910',
  'password12',
  'password123',
  'password1234',
  'qwerty12345',
  'qwertyuiop',
  'admin12345',
  'administrator',
  'letmein123',
  'welcome123',
  'iloveyou123',
  'changeme123',
  'nexacorp123',
  'nexacorp2026',
  'cybersecurity',
  '1111111111',
  '0000000000',
  'abcdefghij',
  'passw0rd123',
  'football123',
  'dragon1234',
  'monkey1234',
  'sunshine12',
  'princess12',
]);

export function isCommonPassword(password: string): boolean {
  const normalized = password.trim().toLowerCase();
  return COMMON_PASSWORDS.has(normalized);
}

export function validatePasswordPolicy(password: string): { ok: true } | { ok: false; reason: string } {
  if (password.length < 10) {
    return { ok: false, reason: 'Password must be at least 10 characters long' };
  }
  if (password.length > 128) {
    return { ok: false, reason: 'Password must not exceed 128 characters' };
  }
  if (isCommonPassword(password)) {
    return { ok: false, reason: 'Password is too common; choose a stronger password' };
  }
  return { ok: true };
}
