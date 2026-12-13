import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const appRoot = new URL("../artifacts/chipforge/", import.meta.url);
const appRequire = createRequire(new URL("package.json", appRoot));
const read = name => readFileSync(new URL(name, appRoot), "utf8");

test("production configuration disables temporary startup diagnostics", () => {
  const eas = JSON.parse(read("eas.json"));
  assert.equal(eas.build.production.env.EXPO_PUBLIC_DIAGNOSTIC_BUILD, "0");
  assert.equal(eas.build.production.autoIncrement, true);
  assert.equal(eas.build.production.env.EXPO_PUBLIC_DOMAIN, "chip-forge-ai.replit.app");
});

test("release preparation preserves the existing Apple identity and app version", () => {
  const { expo } = JSON.parse(read("app.json"));
  assert.equal(expo.name, "Chip Forge SI");
  assert.equal(expo.ios.bundleIdentifier, "com.chipforgeai.app");
  assert.equal(expo.android.package, "com.chipforgeai.app");
  assert.equal(expo.version, "1.0.0");
});

test("Expo's production transformation selects only the normal native entrypoint", () => {
  const { transformSync } = appRequire("@babel/core");
  const pluginPath = new URL("inline-env-vars.js",
    `file://${appRequire.resolve("babel-preset-expo")}`);
  const { expoInlineEnvVars } = appRequire(pluginPath.pathname);
  const original = process.env.EXPO_PUBLIC_DIAGNOSTIC_BUILD;
  try {
    process.env.EXPO_PUBLIC_DIAGNOSTIC_BUILD = "0";
    const result = transformSync(read("index.js"), {
      configFile: false, babelrc: false,
      caller: { name: "metro", isDev: false, platform: "ios" },
      plugins: [expoInlineEnvVars],
    });
    const imports = [];
    new Function("require", result.code)(name => { imports.push(name); });
    assert.deepEqual(imports, ["expo-router/entry"]);
  } finally {
    if (original === undefined) delete process.env.EXPO_PUBLIC_DIAGNOSTIC_BUILD;
    else process.env.EXPO_PUBLIC_DIAGNOSTIC_BUILD = original;
  }
});
