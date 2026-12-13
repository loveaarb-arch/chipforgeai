// Deliberately has no React, native, network, or storage imports. The entrypoint
// can buffer its first checkpoints before loading any application dependencies.
export const STORAGE_KEY = '@chipforge/startup-diagnostics/v1';
export const STAGES = {
  entry: 'Application entry',
  nativeCore: 'React Native core loading',
  diagnosticShell: 'Diagnostic screen loading',
  configuration: 'Environment/configuration checks',
  domain: 'API domain configured',
  authKey: 'Authentication key configured',
  purchaseKey: 'iOS purchase key configured',
  appModules: 'Application/router module loading',
  root: 'Root layout initialization',
  apiClient: 'API/query client initialization',
  fonts: 'Fonts and bundled font assets loading',
  splash: 'Loading screen dismissal',
  authentication: 'Authentication initialization',
  navigation: 'Navigation initialization',
  signIn: 'Sign-in screen rendering',
  apiAuthentication: 'Authenticated API setup',
  accountApi: 'Account access API request',
  purchases: 'Native purchase SDK initialization',
  paywall: 'Subscription screen rendering',
  home: 'Home screen rendering',
  projectsApi: 'Home projects API request',
  errors: 'JavaScript error monitoring',
} as const;
export type Stage = keyof typeof STAGES;
export type Status = 'started' | 'completed' | 'error' | 'timeout' | 'warning';
export type ErrorKind = 'javascript' | 'fatal-javascript' | 'promise-rejection' | 'initialization';
export type Outcome = 'running' | 'sign-in-ready' | 'paywall-ready' | 'home-rendered';
export type SafeError = {
  kind: ErrorKind;
  name: string;
  summary: string;
  locations: string[];
};
export type Checkpoint = {
  at: string;
  elapsedMs: number;
  stage: Stage;
  status: Status;
  error?: SafeError;
};
export type StartupReport = {
  schema: 1;
  startedAt: string;
  outcome: Outcome;
  checkpoints: Checkpoint[];
};
export type DiagnosticStorage = {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
};

const ERROR_NAMES = new Set(['Error', 'TypeError', 'ReferenceError', 'SyntaxError', 'RangeError', 'Invariant Violation']);
const KINDS = new Set<ErrorKind>(['javascript', 'fatal-javascript', 'promise-rejection', 'initialization']);
const SUMMARIES = [
  'Authentication configuration is missing or invalid.',
  'A required native module is missing or unavailable.',
  'Native and JavaScript dependency versions are incompatible.',
  'A property was accessed on an undefined or null value.',
  'A JavaScript identifier is undefined.',
  'A network operation failed.',
  'A permission or keychain operation failed.',
  'A module could not be loaded.',
  'An initialization invariant failed.',
  'JavaScript syntax is invalid.',
  'An error occurred; free-form text was omitted to protect sensitive information.',
] as const;

/** No free-form error text or stack paths are ever retained.
 * Pattern redaction alone cannot guarantee an arbitrary error contains no secret.
 * Keep a known category and numeric stack locations, never messages, objects,
 * URLs, headers, identifiers, or actual configuration values.
 */
export function safeError(error: unknown, kind: ErrorKind): SafeError {
  let name = 'Error';
  let message = '';
  let stack = '';
  try {
    if (error instanceof Error) {
      name = ERROR_NAMES.has(error.name) ? error.name : 'Error';
      message = typeof error.message === 'string' ? error.message.slice(0, 12_000) : '';
      stack = typeof error.stack === 'string' ? error.stack.slice(0, 12_000) : '';
    } else if (typeof error === 'string') {
      message = error.slice(0, 12_000);
    }
  } catch {
    // Even getters on a thrown object must not break the error-reporting path.
  }
  let summary: string = SUMMARIES[10];
  if (/publishable.?key|clerk.*(?:key|config)|missing.*clerk/i.test(message)) summary = SUMMARIES[0];
  else if (/native module|TurboModuleRegistry|requireNativeModule|not.*linked/i.test(message)) summary = SUMMARIES[1];
  else if (/version mismatch|mismatch.*version|worklets.*version|reanimated.*version/i.test(message)) summary = SUMMARIES[2];
  else if (/undefined|null/i.test(message) && /property|properties|object/i.test(message)) summary = SUMMARIES[3];
  else if (name === 'ReferenceError') summary = SUMMARIES[4];
  else if (/network|fetch failed|connection|internet/i.test(message)) summary = SUMMARIES[5];
  else if (/permission|entitlement|keychain|secure.?store/i.test(message)) summary = SUMMARIES[6];
  else if (/cannot find module|unable to resolve|requiring unknown module/i.test(message)) summary = SUMMARIES[7];
  else if (/invariant/i.test(message) || name === 'Invariant Violation') summary = SUMMARIES[8];
  else if (name === 'SyntaxError') summary = SUMMARIES[9];
  return {
    kind, name, summary,
    locations: stack.split('\n').slice(1, 9).flatMap(line => {
      const match = line.match(/:(\d{1,9}):(\d{1,9})\)?\s*$/);
      return match ? [`line ${Number(match[1])}, column ${Number(match[2])}`] : [];
    }),
  };
}

// Validate stored data before displaying it, including old or corrupted records.
export function decodeReport(raw: string | null): StartupReport | null {
  if (!raw) return null;
  if (raw.length > 120_000) throw new Error('Invalid diagnostic record');
  const input = JSON.parse(raw);
  if (input?.schema !== 1 || !Array.isArray(input.checkpoints) ||
      input.checkpoints.length > 200 || !validDate(input.startedAt) ||
      !['running', 'sign-in-ready', 'paywall-ready', 'home-rendered'].includes(input.outcome)) {
    throw new Error('Invalid diagnostic record');
  }
  const checkpoints: Checkpoint[] = input.checkpoints.map((event: Checkpoint) => {
    if (!Object.hasOwn(STAGES, event.stage) ||
        !['started', 'completed', 'error', 'timeout', 'warning'].includes(event.status) ||
        !validDate(event.at) || !Number.isFinite(event.elapsedMs) || event.elapsedMs < 0) {
      throw new Error('Invalid diagnostic checkpoint');
    }
    const checkpoint: Checkpoint = {
      at: event.at, elapsedMs: event.elapsedMs, stage: event.stage, status: event.status,
    };
    if (event.error) {
      if (!KINDS.has(event.error.kind) || !ERROR_NAMES.has(event.error.name) ||
          !SUMMARIES.includes(event.error.summary as typeof SUMMARIES[number]) ||
          !Array.isArray(event.error.locations) || event.error.locations.length > 8 ||
          event.error.locations.some(location => !/^line \d{1,9}, column \d{1,9}$/.test(location))) {
        throw new Error('Invalid diagnostic error');
      }
      checkpoint.error = {
        kind: event.error.kind, name: event.error.name,
        summary: event.error.summary, locations: [...event.error.locations],
      };
    }
    return checkpoint;
  });
  return { schema: 1, startedAt: input.startedAt, outcome: input.outcome, checkpoints };
}

function validDate(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value) &&
    Number.isFinite(Date.parse(value));
}

export class StartupTrace {
  private boot: Checkpoint[] = [];
  private report: StartupReport | null = null;
  private storage: DiagnosticStorage | null = null;
  private queue: Promise<void> = Promise.resolve();
  private timers = new Map<Stage, ReturnType<typeof setTimeout>>();
  private seen = new Set<string>();
  private listeners = new Set<() => void>();
  private firstEntryAt = Date.now();
  private active = false;
  storageIssue: 'read' | 'write' | null = null;

  constructor(private timeoutMs = 30_000) {}

  bootCheckpoint(stage: Stage, status: Status) {
    this.boot.push(this.event(stage, status));
  }

  private event(stage: Stage, status: Status, error?: SafeError): Checkpoint {
    return { stage, status, at: new Date().toISOString(), elapsedMs: Date.now() - this.firstEntryAt, ...(error ? { error } : {}) };
  }

  async attachStorage(storage: DiagnosticStorage): Promise<StartupReport | null> {
    this.storage = storage;
    try {
      return decodeReport(await storage.getItem(STORAGE_KEY));
    } catch {
      this.storageIssue = 'read';
      this.notify();
      return null;
    }
  }

  async begin() {
    if (!this.storage) throw new Error('Diagnostic storage is not ready');
    this.disposeTimers();
    this.seen.clear();
    this.report = { schema: 1, startedAt: new Date(this.firstEntryAt).toISOString(), outcome: 'running', checkpoints: [...this.boot] };
    this.active = true;
    this.save();
    await this.flush();
    // Do not start application code while evidence cannot be persisted.
    if (this.storageIssue) throw new Error('Diagnostic storage is unavailable');
    this.mark('entry', 'completed');
    this.mark('home', 'started', 90_000);
    await this.flush();
  }

  mark(stage: Stage, status: Status, timeoutMs = this.timeoutMs) {
    if (!this.active || !this.report || this.seen.has(`${stage}:${status}`)) return;
    this.seen.add(`${stage}:${status}`);
    this.append(this.event(stage, status));
    if (status === 'started') {
      this.timers.set(stage, setTimeout(() => {
        this.timers.delete(stage);
        this.mark(stage, 'timeout');
      }, timeoutMs));
    } else if (status === 'completed' || status === 'error') {
      const timer = this.timers.get(stage);
      if (timer) clearTimeout(timer);
      this.timers.delete(stage);
    }
  }

  error(stage: Stage, error: unknown, kind: ErrorKind = 'initialization') {
    if (!this.active || !this.report) return;
    const timer = this.timers.get(stage);
    if (timer) clearTimeout(timer);
    this.timers.delete(stage);
    this.append(this.event(stage, 'error', safeError(error, kind)));
  }

  ready(outcome: Exclude<Outcome, 'running'>) {
    if (!this.active || !this.report || this.report.outcome === outcome) return;
    this.report.outcome = outcome;
    // Waiting for the user to sign in or subscribe is not an initialization
    // timeout. Leave API/purchase timers active, but pause the home watchdog.
    const timer = this.timers.get('home');
    if (timer) clearTimeout(timer);
    this.timers.delete('home');
    if (outcome === 'home-rendered') this.mark('home', 'completed');
    this.save();
  }

  resumeHomeWatchdog() {
    if (!this.active || !this.report || this.report.outcome === 'home-rendered' || this.timers.has('home')) return;
    this.report.outcome = 'running';
    this.timers.set('home', setTimeout(() => {
      this.timers.delete('home');
      this.mark('home', 'timeout');
    }, 90_000));
    this.save();
  }

  private append(event: Checkpoint) {
    if (!this.report) return;
    this.report.checkpoints.push(event);
    if (this.report.checkpoints.length > 200) this.report.checkpoints.splice(0, 1);
    this.save();
  }

  private save() {
    if (!this.report || !this.storage) return;
    const value = JSON.stringify(this.report);
    const storage = this.storage;
    this.queue = this.queue.then(() => storage.setItem(STORAGE_KEY, value)).catch(() => {
      this.storageIssue = 'write';
      this.notify();
      console.warn('Startup diagnostics could not persist a checkpoint.');
    });
    this.notify();
  }

  subscribe(listener: () => void) {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  private notify() { this.listeners.forEach(listener => listener()); }
  current() { return this.report ? decodeReport(JSON.stringify(this.report)) : null; }
  isActive() { return this.active; }
  flush() { return this.queue; }
  private disposeTimers() {
    this.timers.forEach(timer => clearTimeout(timer));
    this.timers.clear();
  }
  dispose() { this.disposeTimers(); this.active = false; }
}

// In normal builds this stays inactive: no timers, storage access, or records.
export const startupTrace = new StartupTrace();
