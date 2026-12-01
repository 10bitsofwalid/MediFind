// frontend/tests/roleSelectionEntry.test.mjs
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { registerHooks } from 'node:module';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (
      (specifier.startsWith('./') || specifier.startsWith('../')) &&
      !path.extname(specifier) &&
      context.parentURL?.startsWith('file:')
    ) {
      const parentDir = path.dirname(fileURLToPath(context.parentURL));
      const tsCandidate = path.resolve(parentDir, `${specifier}.ts`);
      if (fs.existsSync(tsCandidate)) {
        return { url: pathToFileURL(tsCandidate).href, shortCircuit: true };
      }
    }
    return nextResolve(specifier, context);
  },
});

class MemoryStorage {
  constructor() {
    this.map = new Map();
  }
  getItem(key) {
    return this.map.has(key) ? this.map.get(key) : null;
  }
  setItem(key, value) {
    this.map.set(key, String(value));
  }
  removeItem(key) {
    this.map.delete(key);
  }
  clear() {
    this.map.clear();
  }
}

const localStorageShim = new MemoryStorage();
const sessionStorageShim = new MemoryStorage();
const assignedUrls = [];

globalThis.localStorage = localStorageShim;
globalThis.sessionStorage = sessionStorageShim;
globalThis.window = {
  location: {
    pathname: '/',
    search: '',
    assign(url) {
      assignedUrls.push(url);
    },
  },
  dispatchEvent() {
    return true;
  },
};

const { AxiosError } = await import('axios');
const { api, resetSessionExpiryGuard } = await import('../src/services/api.ts');
const { USER_TYPE_STORAGE_KEY, resolveInitialAuthState } = await import(
  '../src/app/authSession.ts'
);

beforeEach(() => {
  localStorageShim.clear();
  sessionStorageShim.clear();
  assignedUrls.length = 0;
  resetSessionExpiryGuard();
  globalThis.window.location.pathname = '/';
  globalThis.window.location.search = '';
});

test('Site root entry always opens user selection modal even if a persisted PHARMACY user exists in localStorage', () => {
  localStorageShim.setItem('token', 'persisted_pharmacy_jwt');
  localStorageShim.setItem(
    'user',
    JSON.stringify({
      id: 'usr_ph_1',
      name: 'Owner Name',
      email: 'owner@pharmacy.test',
      role: 'PHARMACY',
      status: 'active',
    })
  );

  const state = resolveInitialAuthState('/');
  assert.equal(state.selectedUserType, null);
  assert.equal(state.isWelcomeOpen, true);
  assert.equal(state.user?.role, 'PHARMACY');
  assert.equal(state.token, 'persisted_pharmacy_jwt');
});

test('Site root entry opens user selection modal even if sessionStorage previously selected PHARMACY or ADMIN', () => {
  sessionStorageShim.setItem(USER_TYPE_STORAGE_KEY, 'PHARMACY');
  const pharmacyRootState = resolveInitialAuthState('/');
  assert.equal(pharmacyRootState.selectedUserType, null);
  assert.equal(pharmacyRootState.isWelcomeOpen, true);

  sessionStorageShim.setItem(USER_TYPE_STORAGE_KEY, 'ADMIN');
  const adminRootState = resolveInitialAuthState('/');
  assert.equal(adminRootState.selectedUserType, null);
  assert.equal(adminRootState.isWelcomeOpen, true);
});

test('Site root entry preserves active CUSTOMER experience on refresh after Customer selection', () => {
  sessionStorageShim.setItem(USER_TYPE_STORAGE_KEY, 'CUSTOMER');
  const customerRootState = resolveInitialAuthState('/');
  assert.equal(customerRootState.selectedUserType, 'CUSTOMER');
  assert.equal(customerRootState.isWelcomeOpen, false);
});

test('Deep pharmacy route refresh preserves selected PHARMACY role when sessionStorage has PHARMACY', () => {
  localStorageShim.setItem('token', 'persisted_pharmacy_jwt');
  localStorageShim.setItem(
    'user',
    JSON.stringify({
      id: 'usr_ph_1',
      name: 'Owner Name',
      email: 'owner@pharmacy.test',
      role: 'PHARMACY',
      status: 'active',
    })
  );
  sessionStorageShim.setItem(USER_TYPE_STORAGE_KEY, 'PHARMACY');

  const state = resolveInitialAuthState('/pharmacy/dashboard');
  assert.equal(state.selectedUserType, 'PHARMACY');
  assert.equal(state.isWelcomeOpen, false);
});

test('Stale user in localStorage without token does not restore an authenticated user', () => {
  localStorageShim.setItem(
    'user',
    JSON.stringify({
      id: 'usr_ph_stale',
      name: 'Stale Owner',
      email: 'stale@pharmacy.test',
      role: 'PHARMACY',
      status: 'active',
    })
  );

  const state = resolveInitialAuthState('/');
  assert.equal(state.user, null);
  assert.equal(state.token, null);
  assert.equal(state.selectedUserType, null);
  assert.equal(state.isWelcomeOpen, true);
});

test('Background /me 401 check on site root does not redirect away from user selection modal', async () => {
  localStorageShim.setItem('token', 'expired_token');
  localStorageShim.setItem('user', JSON.stringify({ id: 'u1', email: 'a@b.com', role: 'PHARMACY' }));

  const originalAdapter = api.defaults.adapter;
  api.defaults.adapter = async (config) => {
    const response = {
      data: { error: { code: 'UNAUTHORIZED', message: 'Expired' } },
      status: 401,
      statusText: '401',
      headers: { 'content-type': 'application/json' },
      config,
    };
    throw new AxiosError('Request failed with status code 401', 'ERR_BAD_REQUEST', config, null, response);
  };

  try {
    await assert.rejects(() => api.get('/me'));
    assert.equal(assignedUrls.length, 0);
    assert.equal(localStorageShim.getItem('token'), null);
    assert.equal(localStorageShim.getItem('user'), null);
  } finally {
    api.defaults.adapter = originalAdapter;
  }
});
