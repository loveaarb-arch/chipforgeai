// Pure helpers: these can be verified on Linux without running an Apple build.
export function chooseSimulatorTargets(inventory) {
  const version = (runtime) => runtime.version.split(".").map(Number);
  const runtimes = (inventory.runtimes ?? [])
    .filter((r) => r.isAvailable && r.identifier.includes(".iOS-") && version(r)[0] >= 17)
    .sort((a, b) => {
      const av = version(a), bv = version(b);
      for (let i = 0; i < Math.max(av.length, bv.length); i++) {
        const diff = (bv[i] ?? 0) - (av[i] ?? 0);
        if (diff) return diff;
      }
      return 0;
    });

  for (const runtime of runtimes) {
    const supported = runtime.supportedDeviceTypes;
    const types = supported?.length ? supported : (inventory.devicetypes ?? []);
    const targets = ["iPhone", "iPad"].map((family) => {
      const existing = (inventory.devices?.[runtime.identifier] ?? [])
        .find((device) => device.isAvailable && device.name.startsWith(family));
      const type = types.find((t) => t.identifier === existing?.deviceTypeIdentifier) ||
        [...types].reverse().find((t) => t.name.startsWith(family));
      return type ? { family, type: type.identifier, runtime: runtime.identifier, runtimeName: runtime.name } : null;
    });
    if (targets.every(Boolean)) return targets;
  }
  throw new Error("No available iOS 17+ simulator runtime supports both iPhone and iPad. No runtime download was attempted.");
}

export function parseLaunchPid(output, bundleId) {
  const escaped = bundleId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = output.match(new RegExp(`^${escaped}:[ \\t]*(\\d+)[ \\t\\r]*$`, "m"));
  const pid = match ? Number(match[1]) : null;
  return Number.isSafeInteger(pid) && pid > 0 ? pid : null;
}

export function simulatorLaunchArgs(deviceId, bundleId, stdoutPath, stderrPath) {
  // --console is a blocking terminal attachment, not a launch/PID response.
  // Redirect app output separately so simctl's normal response remains readable.
  return [
    "simctl", "launch", "--terminate-running-process",
    `--stdout=${stdoutPath}`, `--stderr=${stderrPath}`, deviceId, bundleId,
  ];
}

export function simulatorBuildArgs({ workspace, scheme, derivedData, reactNativePath }) {
  return [
    "build", "-workspace", workspace, "-scheme", scheme,
    "-configuration", "Release", "-sdk", "iphonesimulator",
    "-destination", "generic/platform=iOS Simulator", "-derivedDataPath", derivedData,
    // Xcode owns nested-code signing and the simulator's linked entitlements.
    // "-" is a local ad-hoc identity, not an Apple distribution certificate.
    "CODE_SIGN_IDENTITY=-", "CODE_SIGNING_REQUIRED=YES", "CODE_SIGNING_ALLOWED=YES",
    "AD_HOC_CODE_SIGNING_ALLOWED=YES", "CODE_SIGN_STYLE=Manual",
    "DEVELOPMENT_TEAM=", "PROVISIONING_PROFILE=", "PROVISIONING_PROFILE_SPECIFIER=",
    "CODE_SIGN_INJECT_BASE_ENTITLEMENTS=YES",
    `REACT_NATIVE_PATH=${reactNativePath}`, "IPHONEOS_DEPLOYMENT_TARGET=17.0",
  ];
}

export function hasInvalidCodeSignature(log) {
  return /Taskgated Invalid Signature|SIGKILL \(Code Signature Invalid\)|"namespace"\s*:\s*"CODESIGNING"/i.test(log);
}

export function hasMissingKeychainEntitlements(log) {
  return /Code=-34018|neither application-identifier nor keychain-access-groups entitlements/.test(log);
}

export function pidIsAlive(pid, signal = process.kill) {
  try {
    signal(pid, 0);
    return true;
  } catch (error) {
    if (error.code === "ESRCH") return false;
    if (error.code === "EPERM") return true;
    throw error;
  }
}
