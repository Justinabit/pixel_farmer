// Register / login / logout flow on top of the localStorage store.
// TODO: this is a client-only stand-in for authentication. See save.js for the
// full security note: a real backend is needed for true accounts.

import * as Save from './save.js';

let session = null; // { username, guest? }

// Leading '@' cannot match USERNAME_RE, so the guest namespace can never
// collide with a registered local username (even literally "guest").
export const GUEST_USER = '@guest';
export const USERNAME_RE = /^[A-Za-z0-9_]{3,16}$/;

export function getSession() { return session; }
export function isLoggedIn() { return !!session; }
export function isGuestUser(u) { return u === GUEST_USER; }
export function isGuest() { return !!session?.guest || isGuestUser(session?.username); }
export function displayName(u) { return isGuestUser(u) ? 'Guest' : String(u || 'Guest'); }

export function playAsGuest() {
  session = { username: GUEST_USER, guest: true };
  Save.setLastUser(GUEST_USER);
  return { ok: true, username: GUEST_USER };
}

export function validateUsername(u) {
  if (!u || !u.trim()) return 'Enter a username.';
  if (!USERNAME_RE.test(u.trim())) return '3-16 characters: letters, numbers and _ only.';
  return '';
}
export function validatePassword(p) {
  if (!p) return 'Enter a password.';
  if (p.length < 6) return 'Use at least 6 characters.';
  return '';
}

/** Returns { ok, errors } — errors are keyed for inline display. */
export async function register(username, password, confirm) {
  const errors = {};
  const u = (username || '').trim();
  errors.username = validateUsername(u);
  errors.password = validatePassword(password);
  if (password !== confirm) errors.confirm = 'Passwords do not match.';
  Object.keys(errors).forEach((k) => { if (!errors[k]) delete errors[k]; });
  if (Object.keys(errors).length) return { ok: false, errors };

  const accounts = Save.getAccounts();
  const key = u.toLowerCase();
  if (accounts[key]) {
    return { ok: false, errors: { username: 'That username is already taken.' } };
  }
  try {
    const salt = Save.newSalt();
    const hash = await Save.hashPassword(password, salt);
    accounts[key] = { username: u, salt, hash, createdAt: Date.now() };
    if (!Save.saveAccounts(accounts)) {
      return { ok: false, errors: { form: Save.getLastStorageError()?.message || 'Could not save the account. Check browser storage settings.' } };
    }
    session = { username: u };
    Save.setLastUser(u);
    return { ok: true, errors: {} };
  } catch (err) {
    return { ok: false, errors: { form: err.message || 'Registration failed.' } };
  }
}

export async function login(username, password) {
  const errors = {};
  const u = (username || '').trim();
  if (!u) errors.username = 'Enter a username.';
  if (!password) errors.password = 'Enter a password.';
  if (Object.keys(errors).length) return { ok: false, errors };

  const account = Save.getAccounts()[u.toLowerCase()];
  if (!account) return { ok: false, errors: { username: 'No account with that username.' } };
  try {
    const hash = await Save.hashPassword(password, account.salt);
    if (hash !== account.hash) return { ok: false, errors: { password: 'Wrong password.' } };
    session = { username: account.username };
    Save.setLastUser(account.username);
    return { ok: true, errors: {} };
  } catch (err) {
    return { ok: false, errors: { form: err.message || 'Login failed.' } };
  }
}

export function logout() {
  session = null;
  Save.clearLastUser();
}
