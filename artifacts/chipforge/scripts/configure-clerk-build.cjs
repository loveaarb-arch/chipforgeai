const { createRequire } = require('node:module');

// Resolve the parser from the app's installed SDK, including under pnpm.
const clerkRequire = createRequire(require.resolve('@clerk/expo'));
const { parsePublishableKey } = clerkRequire('@clerk/shared/keys');

function configurationError(message) {
  return new Error(
    `${message} Bundling stopped before packaging the app. No configuration values were logged.`,
  );
}

function validateBackendDomain(domain) {
  if (typeof domain !== 'string' || !domain || domain.trim() !== domain) return false;
  try {
    const url = new URL(`https://${domain}`);
    return url.host === domain && !url.username && !url.password &&
      url.pathname === '/' && !url.search && !url.hash &&
      url.hostname.split('.').every(label =>
        /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label));
  } catch {
    return false;
  }
}

function configureClerkBuild(env) {
  // Match the existing Replit dev/build scripts. The managed input is swapped
  // by the publishing environment; never hardcode a development/live key here.
  const key = env.CLERK_PUBLISHABLE_KEY || env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY;
  let valid = false;
  try {
    valid = typeof key === 'string' && key.trim() === key && Boolean(parsePublishableKey(key));
  } catch {
    // Clerk's parser errors can contain the input. Do not forward them.
  }
  if (!valid) {
    throw new Error(
      'Clerk build configuration is missing or invalid. ' +
      'Supply the managed CLERK_PUBLISHABLE_KEY, or EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY when no managed key is supplied. ' +
      'Expected an exact Clerk publishable key, not a domain, placeholder, secret key, or quoted value. ' +
      'Bundling stopped before packaging the app. No key values were logged.',
    );
  }
  const release = env.NODE_ENV === 'production';
  const domain = env.EXPO_PUBLIC_DOMAIN;
  if (domain !== undefined && !validateBackendDomain(domain)) {
    throw configurationError('EXPO_PUBLIC_DOMAIN must be a backend hostname, not a URL, path, or key.');
  }
  if (release && !domain) {
    throw configurationError('Release configuration requires EXPO_PUBLIC_DOMAIN for the existing backend.');
  }
  if (release && env.EXPO_PUBLIC_DIAGNOSTIC_BUILD &&
      env.EXPO_PUBLIC_DIAGNOSTIC_BUILD !== '0') {
    throw configurationError('Release configuration must disable temporary startup diagnostics.');
  }
  // Match scripts/build.js for native bundling, too. An explicit public URL
  // remains untouched when no managed proxy path is supplied (e.g. development).
  let proxyUrl = env.EXPO_PUBLIC_CLERK_PROXY_URL;
  if (env.CLERK_PROXY_URL) {
    if (!domain) {
      throw configurationError('Clerk build configuration requires EXPO_PUBLIC_DOMAIN when CLERK_PROXY_URL is supplied.');
    }
    if (env.CLERK_PROXY_URL !== '/api/__clerk') {
      throw configurationError('CLERK_PROXY_URL must be the managed Clerk proxy path, not a hostname or key.');
    }
    proxyUrl = `https://${domain}${env.CLERK_PROXY_URL}`;
  }
  if (proxyUrl) {
    let validProxy = false;
    try {
      const url = new URL(proxyUrl);
      validProxy = url.protocol === 'https:' && !url.username && !url.password &&
        url.pathname === '/api/__clerk' && !url.search && !url.hash &&
        (!domain || url.host === domain);
    } catch {
      // URL parser errors can contain input. Use a value-free error below.
    }
    if (!validProxy) {
      throw configurationError('The Clerk proxy must be the HTTPS managed endpoint on the configured backend.');
    }
  }
  env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY = key;
  if (proxyUrl !== undefined) env.EXPO_PUBLIC_CLERK_PROXY_URL = proxyUrl;
  if (release) env.EXPO_PUBLIC_DIAGNOSTIC_BUILD = '0';
}

function createExpoBuildEnvironment(env, deploymentDomain, replId) {
  const result = {
    ...env,
    NODE_ENV: 'production',
    // The deployment host serves assets; the explicit backend may be different.
    EXPO_PUBLIC_DOMAIN: env.EXPO_PUBLIC_DOMAIN || deploymentDomain,
    EXPO_PUBLIC_REPL_ID: replId,
  };
  configureClerkBuild(result);
  return result;
}

module.exports = { configureClerkBuild, createExpoBuildEnvironment };
