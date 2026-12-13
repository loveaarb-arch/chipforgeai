const { getDefaultConfig } = require('expo/metro-config');
const { configureClerkBuild } = require('./scripts/configure-clerk-build.cjs');

// Native release bundling also loads Metro, but bypasses scripts/build.js.
// Forward and validate the same managed Clerk input before Expo inlines it.
configureClerkBuild(process.env);
module.exports = getDefaultConfig(__dirname);
