# Chip Forge SI Startup Check

This is a manual Codemagic workflow, **Chip Forge SI — Startup Check (no upload)**.
It uses `mac_mini_m2`, with a maximum run duration of 60 minutes. It has no automatic
triggers, signing integration, TestFlight upload, or paid browser-preview service.

It consumes Codemagic build minutes. Check the current personal-account free M2
balance before running it; do not enable a subscription to run this check.
The workflow cannot inspect your account's billing status or guarantee free usage
after your allowance is exhausted.

## What it checks

- Reuses the release pipeline's pinned dependencies, Xcode, Expo prebuild, and
  iOS 17 CocoaPods configuration.
- Requires an already installed iOS 17+ simulator runtime; never downloads one.
- Builds a **Release** app for the simulator without Metro. Xcode performs
  local ad-hoc signing during the build, with no Apple team or provisioning profile.
- Does not re-sign the resulting bundle or manufacture keychain entitlements.
  In particular, it never recursively applies app entitlements to frameworks.
- Verifies the emitted ad-hoc signature and records whether the executable has
  Xcode's linked simulator entitlement sections. Those sections are not equivalent
  to `codesign --display --entitlements` output. No Apple certificate, paid
  signing service, or device archive is involved.
- Launches it on both iPhone and iPad simulators and monitors each app process
  for 30 seconds.
- Saves screenshots at 5 and 30 seconds, native/stdout logs, recent crash reports,
  and a source map from the actual simulator build.

JavaScript diagnostic interception is disabled **only in this simulator workflow**
so fatal errors are not hidden behind an alert. The signed release workflow's
diagnostic setting remains unchanged.

## Reading a run

Start this workflow on `main`, not the normal iOS Native Build workflow.
Afterward inspect the build's artifacts:

- `summary.json` and the per-device `result.json`: process-level results.
- `launch-console.log`: the non-interactive launch command and its PID/error response.
- `app-stdout.log` and `app-stderr.log`: the app's output, including exception messages.
- `native-console.log`: the device's native launch logs.
- `screen-5s.png`, `screen-30s.png`, or `screen-at-failure.png`: visible state.
- `crash-reports/*.ips` or `*.crash`, when Apple's crash reporter produced them.
- `simulator-build.log` or `failure.txt` if setup/build failed.
- `simctl-launch-help.log`: output-redirection support is checked before compilation.
- `simulator-signing.log` and `simulator-signing.json`: read-only local signature
  verification; the JSON explicitly does not attest to successful launch.
- `simulator-entitlements.log`: Mach-O load commands used to record Xcode's
  linked simulator entitlement sections.

The checker does not use the blocking `simctl launch --console` command to obtain
a PID. It redirects app stdout/stderr to files and reads the separate launch
response. A missing PID is a launch-verification failure, not evidence that the
app crashed. A verified process that disappears is reported as `process_exited`.
The result also records which phase failed.
Cold simulator launch metadata has a bounded 180-second timeout. A timeout includes
its duration and log filename; it is not converted into a guessed successful PID.
If native logs contain missing keychain-entitlement errors (`-34018`), a surviving
process is classified as `invalid_test_environment` rather than a passing result.
Crash reports containing `CODESIGNING` / `Taskgated Invalid Signature` are also
classified as `invalid_test_environment`, not as evidence of the TestFlight abort.

Artifact patterns exclude compiler intermediates and downloaded SDK source files.

Both devices are checked even when one launch fails. A surviving process does
**not** establish that sign-in works or that the TestFlight crash is fixed.
Simulator binaries and source maps are not interchangeable with a signed
device build. Review the screenshots, then verify the actual installed app
before submitting to Apple.

Local checks: `node --test scripts/ios-startup-check.test.mjs`.
The native check itself requires macOS/Xcode and must not be run in Replit's
Linux workspace.

The previous checker disabled Xcode signing, invented a `SIMULATOR.` keychain
identity, and recursively re-signed the app and frameworks with those app
entitlements. The uploaded run was rejected by macOS as an invalid signature.
Apple warns against placing app entitlements on frameworks:
https://developer.apple.com/documentation/xcode/using-the-latest-code-signature-format

The revised checker lets Xcode generate simulator signing and linked entitlements.
This is a test-setup correction, not a verified native fix. Clerk and SecureStore
still need usable simulator keychain access. Only a Mac run can establish that
the simulator accepts the build; a successful static signature check or local
Node test is not proof. No Codemagic run was started to verify this revision.

## Clerk startup configuration

Both iOS workflows validate the required environment before prebuild/compilation.
The installed Clerk SDK must accept `EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY`; merely
having a nonempty value is not enough. Validation never logs the value or replaces
it with a different environment's key.

Correct this variable in Codemagic's imported `chipforge_release` group, using the
publishable key for the intended Clerk instance and environment. Do not use a
secret key, masked display text, shell-variable name, extra quotes or whitespace.
Keep the app and API on matching Clerk environments; do not rotate Replit-managed
keys, change tenants, or paste any value into chat. A valid format alone does not
prove the key belongs to the right instance.

Run the offline guard tests with:
`node --test scripts/validate-release-environment.test.mjs`.
After correcting Codemagic configuration, manually verify Startup Check, review
the screenshots, and separately verify the installed device build before Apple
resubmission. Do not infer a device fix from a simulator-only result.
