// Player passwords (Matt, Nov 4: "a regular password, with the normal security levels"). Follows
// today's usual advice (NIST SP 800-63B): long enough, not a well-known one, not your phone
// number. No rules about symbols or capitals: they make passwords harder to remember, not safer.
// The server stores only a salted, slow hash (scrypt) and limits wrong guesses.

export const PASSWORD_MIN = 10;
export const PASSWORD_MAX = 128;

/** Passwords people use most, and league words. Checked ignoring case, spaces and digits at the end. */
const COMMON = new Set([
  'password', 'passw0rd', 'qwerty', 'qwertyuiop', 'abc', 'abcdef', 'abcdefg', 'abcdefgh', 'letmein', 'welcome', 'iloveyou',
  'admin', 'login', 'monkey', 'dragon', 'football', 'baseball', 'sunshine', 'princess', 'starwars', 'trustno', 'whatever',
  'pinball', 'flipper', 'flippers', 'splitflipper', 'splitflipperisland', 'splitflip', 'lymans', 'pocpbc', 'knckr', 'tilt', 'multiball'
]);

/** What's wrong with a password, in plain words, or '' when it's fine. */
export function passwordProblem(password: string, phone = ''): string {
  if (typeof password !== 'string' || password.length < PASSWORD_MIN) return `Use at least ${PASSWORD_MIN} characters. A short sentence is easy to remember.`;
  if (password.length > PASSWORD_MAX) return `Use at most ${PASSWORD_MAX} characters.`;
  if (/^(.)\1+$/.test(password)) return "That's one character over and over. Pick something harder to guess.";
  const digits = password.replace(/\D/g, '');
  if (/^\d+$/.test(password) && ('01234567890123456789'.includes(password) || '98765432109876543210'.includes(password))) return "That's a run of numbers. Pick something harder to guess.";
  const plain = password.toLowerCase().replace(/\s+/g, '').replace(/[\d!.@#$%^&*_-]+$/, '');
  if (COMMON.has(plain)) return "That's one of the most-guessed passwords. Pick something else.";
  const phoneDigits = phone.replace(/\D/g, '').slice(-10);
  if (phoneDigits.length === 10 && digits.includes(phoneDigits)) return "Don't use your phone number in your password.";
  return '';
}
