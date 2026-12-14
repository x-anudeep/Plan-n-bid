import { ApiError, passwordProblem, toApiError, toAuthError } from '../api.shared';

test('toApiError keeps readable RPC messages and hides database internals', () => {
  expect(toApiError({ code: '22023', message: 'only draft projects can be submitted' }).message).toBe('Only draft projects can be submitted');
  expect(toApiError({ code: '42501', message: 'new row violates row-level security policy' }).message).toMatch(/not allowed/);
  expect(toApiError({ code: '23505', message: 'duplicate key value violates unique constraint' }).message).toBe('That already exists.');
  expect(toApiError({ code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned' }).message).toMatch(/couldn't find/);
  expect(toApiError(new TypeError('Failed to fetch')).code).toBe('network');
  expect(toApiError({ message: 'permission denied for table x' }).message).toBe('Something went wrong. Try again.');
  const e = new ApiError('x', 'y');
  expect(toApiError(e)).toBe(e);
});

test('toAuthError turns Supabase Auth errors into sign-in messages', () => {
  expect(toAuthError({ code: 'otp_disabled', message: 'Signups not allowed for otp' }).message).toMatch(/Sign up first/);
  expect(toAuthError({ message: 'Signups not allowed for otp' }).code).toBe('otp_disabled');
  expect(toAuthError({ message: 'Token has expired or is invalid' }).code).toBe('otp_expired');
  expect(toAuthError({ status: 429, message: 'slow down' }).code).toBe('rate_limit');
  expect(toAuthError({ code: 'email_address_invalid', message: '' }).message).toMatch(/valid email/);
});

test('password errors are readable', () => {
  expect(toAuthError({ code: 'invalid_credentials', message: 'Invalid login credentials' }).message).toMatch(/Wrong email or password/);
  expect(toAuthError({ message: 'Invalid login credentials', status: 400 }).code).toBe('invalid_credentials');
  expect(toAuthError({ code: 'weak_password', message: 'Password should be at least 6 characters.' }).message).toMatch(/at least 12 characters/);
  expect(toAuthError({ code: 'same_password', message: 'x' }).message).toMatch(/already your password/);
  expect(toAuthError({ name: 'AuthSessionMissingError', message: 'Auth session missing!' }).code).toBe('session_missing');
  expect(passwordProblem('short')).toBe('Use at least 12 characters.');
  expect(passwordProblem('long enough pass', 'other')).toBe("The two passwords don't match.");
  expect(passwordProblem('long enough pass', 'long enough pass')).toBeNull();
});
