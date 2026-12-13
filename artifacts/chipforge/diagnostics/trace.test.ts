import { test } from 'node:test';
import assert from 'node:assert/strict';
import { StartupTrace, STORAGE_KEY, decodeReport, safeError, type DiagnosticStorage } from './trace';
import { installErrorHooks, installRejectionHook } from './error-hooks';

function memoryStorage(initial: string | null = null) {
  let saved = initial;
  const storage: DiagnosticStorage = {
    getItem: async key => { assert.equal(key, STORAGE_KEY); return saved; },
    setItem: async (key, value) => { assert.equal(key, STORAGE_KEY); saved = value; },
  };
  return { storage, saved: () => saved };
}

test('normal mode creates no checkpoints or watchdogs', () => {
  const trace = new StartupTrace();
  trace.mark('entry', 'started');
  trace.error('errors', new Error('not recorded'));
  trace.ready('home-rendered');
  assert.equal(trace.current(), null);
  assert.equal(trace.isActive(), false);
});

test('entry checkpoints and last completed step survive a fresh logger instance', async t => {
  const store = memoryStorage();
  const first = new StartupTrace();
  t.after(() => first.dispose());
  first.bootCheckpoint('entry', 'started');
  first.bootCheckpoint('nativeCore', 'completed');
  await first.attachStorage(store.storage);
  await first.begin();
  first.mark('configuration', 'started');
  first.mark('configuration', 'completed');
  first.mark('authentication', 'started');
  await first.flush();
  const savedBeforeViewing = store.saved();
  const reopened = new StartupTrace();
  const report = await reopened.attachStorage(store.storage);
  assert.equal(report?.checkpoints.at(-1)?.stage, 'authentication');
  assert.equal(report?.checkpoints.filter(event => event.status === 'completed').at(-1)?.stage, 'configuration');
  assert.ok(report?.checkpoints.every(event => /^\d{4}-/.test(event.at) && event.elapsedMs >= 0));
  assert.deepEqual(JSON.parse(store.saved()!), report);
  assert.equal(store.saved(), savedBeforeViewing, 'viewing does not overwrite the previous attempt');
  first.dispose();
});

test('timeouts record evidence without completing or bypassing initialization', async () => {
  const trace = new StartupTrace(10);
  await trace.attachStorage(memoryStorage().storage);
  await trace.begin();
  trace.mark('authentication', 'started');
  await new Promise(resolve => setTimeout(resolve, 30));
  assert.ok(trace.current()?.checkpoints.some(event => event.stage === 'authentication' && event.status === 'timeout'));
  assert.equal(trace.current()?.outcome, 'running');
  assert.ok(!trace.current()?.checkpoints.some(event => event.stage === 'authentication' && event.status === 'completed'));
  trace.dispose();
});

test('unknown error payloads, configuration values, URLs, passwords and tokens never persist', async () => {
  const trace = new StartupTrace();
  const store = memoryStorage();
  await trace.attachStorage(store.storage);
  await trace.begin();
  const error = new Error('Clerk publishableKey pk_live_PRIVATE password=hunter123 Bearer eyJprivate https://private.example/?token=hidden');
  error.name = 'PRIVATE-ERROR-NAME';
  error.stack = `${error.message}\n at token_PRIVATE (https://private.example/bundle.js:123:40)`;
  trace.error('authentication', error);
  trace.error('errors', { password: 'hunter123', email: 'private@example.com' });
  trace.error('errors', 'unstructured secret ABC');
  await trace.flush();
  const value = store.saved()!;
  for (const secret of ['pk_live_', 'PRIVATE', 'hunter123', 'eyJprivate', 'https://', 'hidden', 'private@example.com', 'unstructured secret ABC']) {
    assert.ok(!value.includes(secret), `must not retain ${secret}`);
  }
  assert.equal(trace.current()?.checkpoints.find(event => event.error)?.error?.summary,
    'Authentication configuration is missing or invalid.');
  assert.deepEqual(trace.current()?.checkpoints.find(event => event.error)?.error?.locations, ['line 123, column 40']);
  trace.dispose();
});

test('native-module and dependency errors are categorized without recording module parameters', () => {
  assert.match(safeError(new Error('TurboModuleRegistry missing private-module'), 'javascript').summary, /native module/);
  assert.match(safeError(new Error('Reanimated version mismatch secret'), 'javascript').summary, /incompatible/);
});

test('existing global fatal handlers and native exception return values are preserved', async () => {
  const trace = new StartupTrace();
  await trace.attachStorage(memoryStorage().storage);
  await trace.begin();
  const original = new Error('original error');
  let called = 0;
  let currentHandler = (error: unknown, fatal?: boolean) => {
    called++;
    assert.equal(error, original);
    assert.equal(fatal, true);
  };
  const host = {
    ErrorUtils: { getGlobalHandler: () => currentHandler, setGlobalHandler: (handler: typeof currentHandler) => { currentHandler = handler; } },
    RN$handleException: (error: unknown, fatal: boolean, report: boolean) => {
      assert.equal(error, original); assert.equal(fatal, true); assert.equal(report, true); called++; return false;
    },
  };
  const uninstall = installErrorHooks(host, trace);
  currentHandler(original, true);
  assert.equal(host.RN$handleException(original, true, true), false);
  assert.equal(called, 2);
  assert.equal(trace.current()?.checkpoints.filter(event => event.error?.kind === 'fatal-javascript').length, 2);
  uninstall();
  trace.dispose();
});

test('Hermes unhandled rejections are recorded and still reach the original reporter', async t => {
  const trace = new StartupTrace();
  t.after(() => trace.dispose());
  await trace.attachStorage(memoryStorage().storage);
  await trace.begin();
  const originalError = new Error('network failure PRIVATE');
  let callbacks: { onUnhandled(id: number, error: unknown): void; onHandled?(id: number): void } | undefined;
  let called = 0;
  assert.equal(installRejectionHook({
    HermesInternal: { enablePromiseRejectionTracker(options) { callbacks = options; } },
  }, trace, {
    onUnhandled(id, error) { assert.equal(id, 7); assert.equal(error, originalError); called++; },
    onHandled(id) { assert.equal(id, 7); called++; },
  }), true);
  callbacks!.onUnhandled(7, originalError);
  callbacks!.onHandled!(7);
  assert.equal(called, 2);
  assert.ok(trace.current()?.checkpoints.some(event => event.error?.kind === 'promise-rejection'));
  assert.ok(!JSON.stringify(trace.current()).includes('PRIVATE'));
});

test('original fatal handler exceptions propagate unchanged', async t => {
  const trace = new StartupTrace();
  t.after(() => trace.dispose());
  await trace.attachStorage(memoryStorage().storage);
  await trace.begin();
  const original = new Error('fatal');
  let handler: (error: unknown, fatal?: boolean) => void = () => { throw original; };
  installErrorHooks({ ErrorUtils: {
    getGlobalHandler: () => handler,
    setGlobalHandler: next => { handler = next; },
  } }, trace);
  assert.throws(() => handler(original, true), error => error === original);
});

test('storage failures are explicit and prevent a trace from pretending it can persist', async () => {
  const readFailure = new StartupTrace();
  await readFailure.attachStorage({ getItem: async () => { throw new Error('private'); }, setItem: async () => {} });
  assert.equal(readFailure.storageIssue, 'read');
  await assert.rejects(() => readFailure.begin(), /unavailable/);
  readFailure.dispose();
  const writeFailure = new StartupTrace();
  await writeFailure.attachStorage({ getItem: async () => null, setItem: async () => { throw new Error('private'); } });
  await assert.rejects(() => writeFailure.begin(), /unavailable/);
  assert.equal(writeFailure.storageIssue, 'write');
  writeFailure.dispose();
});

test('signed-out readiness is not reported as a loaded home screen', async () => {
  const trace = new StartupTrace();
  await trace.attachStorage(memoryStorage().storage);
  await trace.begin();
  trace.ready('sign-in-ready');
  assert.equal(trace.current()?.outcome, 'sign-in-ready');
  assert.ok(!trace.current()?.checkpoints.some(event => event.stage === 'home' && event.status === 'completed'));
  trace.resumeHomeWatchdog();
  trace.ready('home-rendered');
  assert.equal(trace.current()?.outcome, 'home-rendered');
  assert.ok(trace.current()?.checkpoints.some(event => event.stage === 'home' && event.status === 'completed'));
  trace.dispose();
});

test('bounded reports reject corrupted or unsafe saved data', async () => {
  const trace = new StartupTrace();
  const store = memoryStorage();
  await trace.attachStorage(store.storage);
  await trace.begin();
  for (let i = 0; i < 240; i++) trace.error('errors', new Error('safe'));
  await trace.flush();
  assert.equal(decodeReport(store.saved())?.checkpoints.length, 200);
  assert.throws(() => decodeReport(JSON.stringify({ schema: 1, checkpoints: [{ stage: 'secret' }] })));
  const corrupted = trace.current()!;
  corrupted.checkpoints[0].error!.summary = 'secret';
  assert.throws(() => decodeReport(JSON.stringify(corrupted)));
  trace.dispose();
});
