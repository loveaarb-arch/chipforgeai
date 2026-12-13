const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const { configureClerkBuild, createExpoBuildEnvironment } = require('./configure-clerk-build.cjs');

// Offline fixtures only; no account credentials.
const key = `pk_live_${Buffer.from('fixture.example.com$').toString('base64')}`;
const release = () => ({
  NODE_ENV: 'production',
  CLERK_PUBLISHABLE_KEY: key,
  EXPO_PUBLIC_DOMAIN: 'backend.example.com',
  CLERK_PROXY_URL: '/api/__clerk',
});

test('native Release keeps the key, backend, and managed proxy separate', () => {
  const env = release();
  configureClerkBuild(env);
  assert.equal(env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY, key);
  assert.equal(env.EXPO_PUBLIC_DOMAIN, 'backend.example.com');
  assert.equal(env.EXPO_PUBLIC_CLERK_PROXY_URL, 'https://backend.example.com/api/__clerk');
  assert.equal(env.EXPO_PUBLIC_DIAGNOSTIC_BUILD, '0');
});

test('native Release refuses a missing backend before mutating any values', () => {
  const env = release();
  delete env.EXPO_PUBLIC_DOMAIN;
  const before = { ...env };
  assert.throws(() => configureClerkBuild(env), /Release configuration requires EXPO_PUBLIC_DOMAIN/);
  assert.deepEqual(env, before);
});

test('hosted assets can use another host without changing the existing backend', () => {
  const input = release();
  const env = createExpoBuildEnvironment(input, 'publishing-copy.example.com', 'fixture-repl');
  assert.equal(env.EXPO_PUBLIC_DOMAIN, 'backend.example.com');
  assert.equal(env.EXPO_PUBLIC_CLERK_PROXY_URL, 'https://backend.example.com/api/__clerk');
  assert.equal(env.EXPO_PUBLIC_REPL_ID, 'fixture-repl');
  assert.equal(input.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY, undefined);
});

test('uses injected deployment host only when no explicit backend was configured', () => {
  const input = release();
  delete input.EXPO_PUBLIC_DOMAIN;
  const env = createExpoBuildEnvironment(input, 'backend.example.com', 'fixture-repl');
  assert.equal(env.EXPO_PUBLIC_DOMAIN, 'backend.example.com');
});

test('the hosted production builder cannot inherit development mode', () => {
  const input = { ...release(), NODE_ENV: 'development' };
  const env = createExpoBuildEnvironment(input, 'assets.example.com', 'fixture-repl');
  assert.equal(env.NODE_ENV, 'production');
  assert.equal(env.EXPO_PUBLIC_DIAGNOSTIC_BUILD, '0');
  assert.equal(input.NODE_ENV, 'development');
});

test('Release rejects diagnostic mode instead of shipping a diagnostic shell', () => {
  const env = { ...release(), EXPO_PUBLIC_DIAGNOSTIC_BUILD: '1' };
  assert.throws(() => configureClerkBuild(env), /disable temporary startup diagnostics/);
  assert.equal(env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY, undefined);
});

test('backend accepts only a hostname, not a key, URL, credentials, or path', () => {
  for (const domain of [key, 'https://backend.example.com', 'backend.example.com/api',
    'user@backend.example.com', 'backend.example.com?query=1', 'backend.example.com#fragment',
    ' backend.example.com', 'backend.example.com\n', '']) {
    const env = { ...release(), EXPO_PUBLIC_DOMAIN: domain };
    assert.throws(() => configureClerkBuild(env), /EXPO_PUBLIC_DOMAIN/);
    assert.equal(env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY, undefined);
  }
});

test('rejects swapped or cross-backend proxy values without exposing them', () => {
  for (const proxy of ['http://backend.example.com/api/__clerk',
    'https://other.example.com/api/__clerk', key, '/api/__clerk',
    'https://user:password@backend.example.com/api/__clerk']) {
    const env = { ...release(), EXPO_PUBLIC_CLERK_PROXY_URL: proxy };
    delete env.CLERK_PROXY_URL;
    assert.throws(() => configureClerkBuild(env), (error) => {
      assert.match(error.message, /Clerk proxy must be/);
      assert.ok(!error.message.includes(proxy));
      return true;
    });
  }
});

test('rejects an absolute URL in the managed proxy path field', () => {
  const env = { ...release(), CLERK_PROXY_URL: 'https://backend.example.com/api/__clerk' };
  assert.throws(() => configureClerkBuild(env), /managed Clerk proxy path/);
});

test('the iOS production transformer embeds all release inputs separately', () => {
  const result = spawnSync(process.execPath, ['-e', `
    const assert = require('node:assert/strict');
    const path = require('node:path');
    require('./metro.config.js');
    const { transformSync } = require('@babel/core');
    const { expoInlineEnvVars } = require(path.join(
      path.dirname(require.resolve('babel-preset-expo')), 'inline-env-vars.js'));
    const source = 'module.exports = {' +
      'key: process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY,' +
      'backend: process.env.EXPO_PUBLIC_DOMAIN,' +
      'proxy: process.env.EXPO_PUBLIC_CLERK_PROXY_URL,' +
      'diagnostics: process.env.EXPO_PUBLIC_DIAGNOSTIC_BUILD };';
    const result = transformSync(source, {
      configFile: false, babelrc: false,
      caller: { name: 'metro', isDev: false, platform: 'ios' },
      plugins: [expoInlineEnvVars],
    });
    const output = { exports: null };
    new Function('module', result.code)(output);
    assert.deepEqual(output.exports, {
      key: process.env.CLERK_PUBLISHABLE_KEY,
      backend: 'backend.example.com',
      proxy: 'https://backend.example.com/api/__clerk',
      diagnostics: '0',
    });
  `], {
    cwd: path.join(__dirname, '..'),
    env: {
      ...process.env, ...release(),
      EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY: 'masked-placeholder',
      EXPO_PUBLIC_CLERK_PROXY_URL: 'https://stale.example.com/api/__clerk',
    },
    encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.stderr);
});
