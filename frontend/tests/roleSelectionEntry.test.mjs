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
const { authService, AuthServiceError } = await import('../src/services/authService.ts');
const { USER_TYPE_STORAGE_KEY, resolveInitialAuthState } = await import(
  '../src/app/authSession.ts'
);
const { customerAccountService } = await import(
  '../src/features/customer/services/customerAccountService.ts'
);
const { reviewService } = await import(
  '../src/features/customer/services/reviewService.ts'
);
const { alertService } = await import(
  '../src/features/customer/services/alertService.ts'
);
const { reportService } = await import(
  '../src/features/customer/services/reportService.ts'
);
const { reservationService } = await import(
  '../src/features/customer/services/reservationService.ts'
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

test('Background non-/me 401 on site root clears stale auth without redirecting to session_expired login', async () => {
  localStorageShim.setItem('token', 'expired_customer_token');
  localStorageShim.setItem('user', JSON.stringify({ id: 'u2', email: 'c@b.com', role: 'CUSTOMER' }));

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
    await assert.rejects(() => api.get('/v1/search-history'));
    assert.equal(assignedUrls.length, 0);
    assert.equal(localStorageShim.getItem('token'), null);
    assert.equal(localStorageShim.getItem('user'), null);
  } finally {
    api.defaults.adapter = originalAdapter;
  }
});

test('Mock mode customer account and review services stay local without hitting backend with mock tokens', async () => {
  localStorageShim.setItem('token', 'local_session_customer_demo_1');
  localStorageShim.setItem(
    'user',
    JSON.stringify({ id: 'customer_demo_1', name: 'Demo Customer', email: 'c@b.com', role: 'CUSTOMER' })
  );

  let httpCalls = 0;
  const originalAdapter = api.defaults.adapter;
  api.defaults.adapter = async (config) => {
    httpCalls += 1;
    throw new Error(`Unexpected HTTP call in mock mode: ${config.url}`);
  };

  try {
    await customerAccountService.recordSearch({ query: 'Napa', area: 'Dhanmondi' });
    const history = await customerAccountService.getSearchHistory(6);
    assert.equal(history.length, 1);
    assert.equal(history[0].query, 'Napa');

    await customerAccountService.saveMedicine({ medicineId: 'med_1', medicineName: 'Napa' });
    const saved = await customerAccountService.getSavedMedicines();
    assert.equal(saved.length, 1);

    await reviewService.createReview({ pharmacyId: 'pharma-1', rating: 5, comment: 'Great' });
    const reviews = await reviewService.getPharmacyReviews('pharma-1');
    assert.equal(reviews.totalCount, 1);

    await alertService.subscribeAlert({
      medicineId: 'med_1',
      medicineName: 'Napa',
      area: 'Dhanmondi',
      emailOrPhone: 'c@b.com',
    });
    const alerts = await alertService.getMyAlerts();
    assert.equal(alerts.length, 1);

    await reportService.submitReport({
      pharmacyId: 'pharma-1',
      pharmacyName: 'Green Cross Pharmacy',
      medicineId: 'med_1',
      medicineName: 'Napa',
      issueType: 'out_of_stock',
    });
    const reports = await reportService.getMyReports();
    assert.equal(reports.length, 1);

    const createdRes = await reservationService.createReservation({
      pharmacyId: 'pharma-1',
      pharmacyName: 'Green Cross Pharmacy',
      medicineId: 'med_1',
      medicineName: 'Napa',
      quantity: 1,
    });
    const myRes = await reservationService.getMyReservations('customer_demo_1');
    assert.equal(myRes.length, 1);
    await reservationService.cancelReservation(createdRes.id, 'Changed mind', 'customer_demo_1');

    assert.equal(httpCalls, 0);
    assert.equal(localStorageShim.getItem('token'), 'local_session_customer_demo_1');
  } finally {
    api.defaults.adapter = originalAdapter;
  }
});

test('Mock mode sign-in and sign-up work for Customer, Pharmacy Owner, and Admin, and enforce expectedRole', async () => {
  // 1. Seeded Customer sign in
  const custLogin = await authService.login({
    email: 'customer@medifind.bd',
    password: 'Customer#2026',
    expectedRole: 'CUSTOMER',
  });
  assert.equal(custLogin.user.role, 'CUSTOMER');
  assert.ok(custLogin.token);

  // 2. Seeded Pharmacy Owner sign in
  const ownerLogin = await authService.login({
    email: 'greencross@medifind.bd',
    password: 'GreenCross#2026',
    expectedRole: 'PHARMACY',
  });
  assert.equal(ownerLogin.user.role, 'PHARMACY');

  // 3. Dev Admin sign in
  const adminLogin = await authService.login({
    email: 'admin@medifind.bd',
    password: '123-456',
    expectedRole: 'ADMIN',
  });
  assert.equal(adminLogin.user.role, 'ADMIN');

  // 4. Role mismatch on login throws 403 ROLE_MISMATCH and does not overwrite session
  localStorageShim.removeItem('token');
  localStorageShim.removeItem('user');
  await assert.rejects(
    () =>
      authService.login({
        email: 'customer@medifind.bd',
        password: 'Customer#2026',
        expectedRole: 'ADMIN',
      }),
    (err) => err instanceof AuthServiceError && err.status === 403 && err.code === 'ROLE_MISMATCH'
  );
  assert.equal(localStorageShim.getItem('token'), null);
  assert.equal(localStorageShim.getItem('user'), null);

  // 5. Public registration succeeds for CUSTOMER and PHARMACY, rejects ADMIN
  const newCustomer = await authService.register({
    name: 'New Customer',
    email: 'new.customer@example.com',
    password: 'Password123',
    role: 'CUSTOMER',
  });
  assert.equal(newCustomer.user.role, 'CUSTOMER');

  const newOwner = await authService.register({
    name: 'New Owner',
    email: 'new.owner@example.com',
    password: 'Password123',
    role: 'PHARMACY',
  });
  assert.equal(newOwner.user.role, 'PHARMACY');

  await assert.rejects(
    () =>
      authService.register({
        name: 'Blocked Admin',
        email: 'blocked.admin@example.com',
        password: 'Password123',
        role: 'ADMIN',
      }),
    (err) => err instanceof AuthServiceError && err.status === 403 && err.code === 'FORBIDDEN_ROLE'
  );
});

test('Live mode authService enforces expectedRole and treats 404 USER_NOT_FOUND from /me as invalid session', async () => {
  localStorageShim.setItem('medifind_dev_mock_api', 'false');
  const originalAdapter = api.defaults.adapter;

  api.defaults.adapter = async (config) => {
    const url = config.url || '';
    if (url.includes('/auth/login')) {
      return {
        data: {
          token: 'jwt_customer_token',
          user: { id: 'c1', name: 'Cust', email: 'c@example.com', role: 'CUSTOMER', status: 'blocked' },
        },
        status: 200,
        statusText: '200',
        headers: { 'content-type': 'application/json' },
        config,
      };
    }
    if (url.includes('/me')) {
      const response = {
        data: { error: { code: 'USER_NOT_FOUND', message: 'User profile not found.' } },
        status: 404,
        statusText: '404',
        headers: { 'content-type': 'application/json' },
        config,
      };
      throw new AxiosError('Not Found', 'ERR_BAD_REQUEST', config, null, response);
    }
    throw new Error(`Unexpected URL: ${url}`);
  };

  try {
    // Blocked status maps to suspended and is rejected at login
    await assert.rejects(
      () => authService.login({ email: 'c@example.com', password: 'secret', expectedRole: 'CUSTOMER' }),
      (err) => err instanceof AuthServiceError && err.status === 403 && err.code === 'ACCOUNT_SUSPENDED'
    );

    // Role mismatch rejected before saving token
    api.defaults.adapter = async (config) => {
      if ((config.url || '').includes('/auth/login')) {
        return {
          data: {
            token: 'jwt_customer_token',
            user: { id: 'c1', name: 'Cust', email: 'c@example.com', role: 'CUSTOMER', status: 'active' },
          },
          status: 200,
          statusText: '200',
          headers: { 'content-type': 'application/json' },
          config,
        };
      }
      const response = {
        data: { error: { code: 'USER_NOT_FOUND', message: 'User profile not found.' } },
        status: 404,
        statusText: '404',
        headers: { 'content-type': 'application/json' },
        config,
      };
      throw new AxiosError('Not Found', 'ERR_BAD_REQUEST', config, null, response);
    };

    await assert.rejects(
      () => authService.login({ email: 'c@example.com', password: 'secret', expectedRole: 'PHARMACY' }),
      (err) => err instanceof AuthServiceError && err.status === 403 && err.code === 'ROLE_MISMATCH'
    );
    assert.equal(localStorageShim.getItem('token'), null);

    // /me returning 404 USER_NOT_FOUND throws AuthServiceError instead of preserving deleted user
    localStorageShim.setItem('token', 'deleted_user_jwt');
    localStorageShim.setItem('user', JSON.stringify({ id: 'c1', email: 'c@example.com', role: 'CUSTOMER' }));
    await assert.rejects(
      () => authService.getMe(),
      (err) => err instanceof AuthServiceError && err.status === 404 && err.code === 'USER_NOT_FOUND'
    );
  } finally {
    api.defaults.adapter = originalAdapter;
  }
});
