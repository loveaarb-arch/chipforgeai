import type { StartupTrace } from './trace';

type ErrorHandler = (error: unknown, fatal?: boolean) => void;
type ExceptionHandler = (error: unknown, fatal: boolean, reportToConsole: boolean) => boolean;
export type ErrorHost = {
  ErrorUtils?: {
    getGlobalHandler(): ErrorHandler;
    setGlobalHandler(handler: ErrorHandler): void;
  };
  RN$handleException?: ExceptionHandler;
};

// Preserve the original handler and return value. Unlike the previous
// diagnostic entrypoint, never report a fatal exception as "handled".
export function installErrorHooks(host: ErrorHost, trace: StartupTrace) {
  const previous = host.ErrorUtils?.getGlobalHandler();
  const handler: ErrorHandler = (error, fatal) => {
    trace.error('errors', error, fatal ? 'fatal-javascript' : 'javascript');
    previous?.(error, fatal);
  };
  if (host.ErrorUtils && previous) host.ErrorUtils.setGlobalHandler(handler);
  const originalException = host.RN$handleException;
  const exceptionHandler: ExceptionHandler = (error, fatal, reportToConsole) => {
    trace.error('errors', error, fatal ? 'fatal-javascript' : 'javascript');
    return originalException?.(error, fatal, reportToConsole) ?? false;
  };
  if (originalException) host.RN$handleException = exceptionHandler;
  return () => {
    if (host.ErrorUtils && previous) host.ErrorUtils.setGlobalHandler(previous);
    if (originalException) host.RN$handleException = originalException;
  };
}

type RejectionOptions = {
  allRejections?: boolean;
  onUnhandled(id: number, error: unknown): void;
  onHandled?(id: number): void;
};
type RejectionHost = {
  HermesInternal?: { enablePromiseRejectionTracker(options: RejectionOptions): void };
  addEventListener?: (name: string, handler: (event: { reason: unknown }) => void) => void;
};

export function installRejectionHook(host: RejectionHost, trace: StartupTrace, original: RejectionOptions) {
  if (host.HermesInternal?.enablePromiseRejectionTracker) {
    host.HermesInternal.enablePromiseRejectionTracker({
      ...original,
      allRejections: true,
      onUnhandled(id, error) {
        trace.error('errors', error, 'promise-rejection');
        original.onUnhandled(id, error);
      },
    });
    return true;
  }
  if (typeof host.addEventListener === 'function') {
    host.addEventListener('unhandledrejection', event => {
      trace.error('errors', event.reason, 'promise-rejection');
    });
    return true;
  }
  return false;
}
