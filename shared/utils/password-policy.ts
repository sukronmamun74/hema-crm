// Shared by the UI (live hints) and the server (enforcement). SEC-AUTH-1
// The list holds the most common leaked passwords and keyboard/brand patterns;
// it is a floor, not a full breach corpus (a HIBP k-anonymity check can be added later).
const COMMON = new Set([
  '1234567890', '12345678910', '0123456789', 'qwertyuiop', 'password1', 'password12', 'password123',
  'passw0rd123', 'iloveyou12', 'qwerty1234', 'qwerty12345', '1q2w3e4r5t', '1qaz2wsx3edc', 'asdfghjkl1',
  'zxcvbnm123', 'abc1234567', 'abcd123456', 'aaaaaaaaaa', '1111111111', '0000000000', '1234512345',
  'admin12345', 'administrator', 'welcome123', 'letmein123', 'sayang1234', 'bismillah1', 'indonesia1',
  'indonesia123', 'jakarta123', 'bandung123', 'surabaya123', 'katasandi1', 'katasandi123', 'rahasia123',
  'hemacrm123', 'hema123456', 'football12', 'princess12', 'sunshine12', 'superman12', 'monkey1234',
  'dragon1234', 'master1234', 'changeme12', 'trustno123'
])

export const PASSWORD_MIN_LENGTH = 10
export const PASSWORD_MAX_LENGTH = 128

/** Returns an Indonesian error message, or null when the password is acceptable. */
export function passwordProblem(password: string, context: { email?: string, name?: string } = {}): string | null {
  if (password.length < PASSWORD_MIN_LENGTH) return `Password minimal ${PASSWORD_MIN_LENGTH} karakter`
  if (password.length > PASSWORD_MAX_LENGTH) return `Password maksimal ${PASSWORD_MAX_LENGTH} karakter`
  const lower = password.toLowerCase()
  if (COMMON.has(lower)) return 'Password ini terlalu umum, pilih yang lain'
  if (/^(.)\1+$/.test(password)) return 'Password tidak boleh satu karakter berulang'
  const local = context.email?.split('@')[0]?.toLowerCase()
  if (local && local.length >= 4 && lower.includes(local)) return 'Password tidak boleh memuat email kamu'
  const name = context.name?.toLowerCase().replace(/\s+/g, '')
  if (name && name.length >= 4 && lower.replace(/\s+/g, '').includes(name)) return 'Password tidak boleh memuat nama kamu'
  return null
}
