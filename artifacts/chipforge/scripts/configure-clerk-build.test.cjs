const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { configureClerkBuild } = require('./configure-clerk-build.cjs');

// Offline synthetic fixtures, not real account credentials.
const fakeKey = (type, host = 'fixture.example.com') =>
  `pk_${type}_${Buffer.from(`${host}$`).toString('base64')}`;

test('forwards the managed input for both development and production', () => {
  for (const type of ['test', 'live']) {
    const key = fakeKey(type);
    const env = {
      CLERK_PUBLISHABLE_KEY: key,
      EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY: 'masked-placeholder',
      EXPO_PUBLIC_CLERK_PROXY_URL: 'https://api.example.com/api/__clerk',
      UNRELATED: 'unchanged',
    };
    const original = { ...env };
    configureClerkBuild(env);
    assert.deepEqual(env, { ...original, EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY: key });
    assert.equal(env.CLERK_PUBLISHABLE_KEY, key);
    assert.equal(env.EXPO_PUBLIC_CLERK_PROXY_URL, 'https://api.example.com/api/__clerk');
    assert.equal(env.UNRELATED, 'unchanged');
  }
});

test('preserves an explicitly supplied native key when no managed input exists', () => {
  for (const managed of [undefined, '']) {
    const key = fakeKey('live');
    const env = { CLERK_PUBLISHABLE_KEY: managed, EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY: key };
    configureClerkBuild(env);
    assert.equal(env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY, key);
  }
});

test('uses the managed environment even if a different valid public input exists', () => {
  const env = {
    CLERK_PUBLISHABLE_KEY: fakeKey('live'),
    EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY: fakeKey('test'),
  };
  configureClerkBuild(env);
  assert.equal(env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY, fakeKey('live'));
});

test('forwards the managed production proxy using the injected deployment domain', () => {
  const env = {
    CLERK_PUBLISHABLE_KEY: fakeKey('live'),
    CLERK_PROXY_URL: '/api/__clerk',
    EXPO_PUBLIC_DOMAIN: 'api.example.com',
    EXPO_PUBLIC_CLERK_PROXY_URL: 'https://old.example.com/api/__clerk',
  };
  configureClerkBuild(env);
  assert.equal(env.EXPO_PUBLIC_CLERK_PROXY_URL, 'https://api.example.com/api/__clerk');
});

test('does not invent a proxy in development', () => {
  const env = { CLERK_PUBLISHABLE_KEY: fakeKey('test') };
  configureClerkBuild(env);
  assert.equal(Object.hasOwn(env, 'EXPO_PUBLIC_CLERK_PROXY_URL'), false);
});

test('fails without exposing configuration if the managed proxy has no domain', () => {
  const env = { CLERK_PUBLISHABLE_KEY: fakeKey('live'), CLERK_PROXY_URL: '/api/__clerk' };
  const original = { ...env };
  assert.throws(() => configureClerkBuild(env), /requires EXPO_PUBLIC_DOMAIN/);
  assert.deepEqual(env, original);
});

test('rejects invalid inputs without exposing them or falling back to another environment', () => {
  const invalid = [
    undefined, '', 'fixture.example.com', '••••••••',
    '$CLERK_PUBLISHABLE_KEY', '${CLERK_PUBLISHABLE_KEY}',
    'sk_test_synthetic_fixture', 'pk_test_invalid',
    `pk_test_${Buffer.from('missing-terminator').toString('base64')}`,
    `"${fakeKey('test')}"`, ` ${fakeKey('test')}`, `${fakeKey('test')}\n`,
  ];
  for (const value of invalid) {
    const cases = [{ EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY: value }];
    if (value) {
      cases.push({
        CLERK_PUBLISHABLE_KEY: value,
        EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY: fakeKey('live'),
      });
    }
    for (const env of cases) {
      const original = { ...env };
      assert.throws(() => configureClerkBuild(env), (error) => {
        assert.match(error.message, /Bundling stopped before packaging/);
        if (value) assert.ok(!error.message.includes(value), 'Must not reveal the input');
        return true;
      });
      assert.deepEqual(env, original, 'Failure must not mutate the environment');
    }
  }
});

test('Metro forwards the key before the actual Expo production inlining plugin runs', () => {
  const key = fakeKey('live');
  const result = spawnSync(process.execPath, ['-e', `
    const assert = require('node:assert/strict');
    const path = require('node:path');
    const { transformSync } = require('@babel/core');
    require('./metro.config.js');
    const plugin = require(path.join(path.dirname(require.resolve('babel-preset-expo')), 'inline-env-vars.js'));
    const result = transformSync('module.exports = process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY;', {
      configFile: false, babelrc: false,
      caller: { name: 'metro', isDev: false, platform: 'ios' },
      plugins: [plugin.expoInlineEnvVars],
    });
    const output = { exports: null };
    new Function('module', result.code)(output);
    assert.equal(output.exports, process.env.CLERK_PUBLISHABLE_KEY);
    assert.equal(process.env.EXPO_PUBLIC_CLERK_PROXY_URL, 'https://api.example.com/api/__clerk');
  `], {
    cwd: path.join(__dirname, '..'),
    env: {
      ...process.env,
      NODE_ENV: 'production',
      CLERK_PUBLISHABLE_KEY: key,
      EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY: 'masked-placeholder',
      EXPO_PUBLIC_DOMAIN: 'api.example.com',
      CLERK_PROXY_URL: '/api/__clerk',
    },
    encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.stderr);
});

test('Metro refuses invalid configuration before producing its bundling config', () => {
  const result = spawnSync(process.execPath, ['-e', "require('./metro.config.js')"], {
    cwd: path.join(__dirname, '..'),
    env: {
      ...process.env,
      CLERK_PUBLISHABLE_KEY: 'invalid-managed-fixture',
      EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY: fakeKey('live'),
    },
    encoding: 'utf8',
  });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Bundling stopped before packaging/);
  assert.ok(!result.stderr.includes('invalid-managed-fixture'));
});
