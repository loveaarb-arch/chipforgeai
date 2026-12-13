# Temporary startup diagnostics

This is diagnostic instrumentation, **not a confirmed fix** for the installed
TestFlight build 79. It needs a new native build. A backend Republish does not
change the installed app.

## Architecture and scope

- Expo SDK 54, React Native 0.81.5, Hermes, existing Expo Router routes.
- `index.js` is the native entry; `index.web.js` remains the normal web entry.
- Uses the already installed AsyncStorage module and only its own
  `@chipforge/startup-diagnostics/v1` key. No new dependency or native module.
- The phone connects to the existing API; it has no direct database connection.
- No normal screen styling, sign-in behavior, paid-access checks, API responses,
  retries, app identifiers, or subscription policies are changed.
- In the **explicitly enabled diagnostic build only**, an independent screen
  precedes the normal router, custom fonts, Clerk, and purchase initialization.
  This temporary opening screen was approved by the user.

## Enable, build, and access

Set the non-secret `EXPO_PUBLIC_DIAGNOSTIC_BUILD` to `1` in the **native build
environment**. This must be present while Metro bundles the native app; setting
it only on a running backend is insufficient. The production profile in
`eas.json` explicitly enables it temporarily for this diagnostic build.

If an Expo Launch setup session was opened before these changes, leave that
session and start the iOS publishing flow again so it uses the updated source.
Preserve the existing App Store listing/bundle ID and verify the selected listing.
The user must initiate any build/upload themselves. Do not submit a diagnostic
build for App Review. No build or submission is started by this implementation.

After installing the **new** diagnostic build through TestFlight:

1. Open the app. It shows **Startup diagnostics**.
2. **View last startup** reads the previous attempt without overwriting it.
3. **Run traced startup** replaces the previous report and opens the normal app.
4. If the app crashes or stalls, fully close it and reopen it.
5. Tap **View last startup**; screenshot the relevant checkpoint/error rows.

No export/upload button is added: sharing is manual and nothing is transmitted.
Reports are local and bounded to 200 checkpoints for one attempt. Reinstalling
the app can erase them. The entry timestamps precede the user's tap; time spent
on the diagnostic screen contributes to the elapsed time. Watchdogs start only
when traced startup is requested.

## What is traced

- First JavaScript entry and React Native core loading (buffered until storage
  can be initialized).
- Diagnostic screen/storage readiness; application/router imports and root layout.
- Configuration **presence only**, not actual keys, domains, tokens or values.
- API client creation, authenticated API setup, account access request, projects request.
- Fonts and their bundled assets; existing splash dismissal.
- Authentication start/readiness, router readiness, sign-in screen, purchase SDK
  configuration, subscription screen, and home React rendering.
- JavaScript global exceptions, React error-boundary errors, and Hermes unhandled
  rejections, forwarding to original reporting handlers.
- 30-second initialization watchdogs, 45 seconds for authentication, and a
  90-second home watchdog. Timers record warnings, never bypass or retry a step.
  Home waiting is paused at sign-in or subscription UI; a signed-in transition
  resumes it. Seeing sign-in/paywall is never labeled home success.

No extra initialization/API calls are made solely for diagnostics. Recording
`home-rendered` means React reached and committed the home route, not proof that
the native pixels or every operation work correctly. Home API loading is a
separate checkpoint.

## Privacy and error handling

Free-form error messages and raw stacks can contain secrets, account data, URLs,
headers, or bodies, so they are **never stored or displayed**. Diagnostics retain
an allowlisted error name/category and numeric stack line/column positions.
Unknown messages are recorded as an unspecified error. This intentionally trades
message detail for a stronger privacy guarantee. Saved records are validated
before display.

Fatal exceptions still reach the original React Native handlers; the old
diagnostic alert implementation that swallowed them is removed. Promise
rejections still use React Native's original Hermes reporter. There are no
automatic auth bypasses, retries, fallback app screens, or success substitutions.
Existing app fallback behavior (e.g. its font-error handling) is preserved.

## Limits

- No JavaScript system can record native startup **before JavaScript executes**.
- A native abort cannot be caught by these JavaScript handlers.
- AsyncStorage writes are asynchronous. Buffered first-entry events are persisted
  before router loading, but an abrupt termination may lose the latest write.
  Storage problems are shown explicitly and block starting a trace.
- If even the minimal diagnostic shell/native storage crashes, a report may not
  exist. This points earlier than the app providers, not to a specific culprit.
- Logging changes timing. A diagnostic build passing is not proof the normal
  release build is fixed.

## Remove/disable

Before a normal release, remove `EXPO_PUBLIC_DIAGNOSTIC_BUILD` or set it to `0`
both in the native build environment and the production profile in `eas.json`.
Create another native build. The regular entrypoint immediately loads the
unchanged router; trace calls remain inactive (no storage, timers, or records).
The existing saved report is not automatically deleted or uploaded.

## Checks

Run the focused pure-JavaScript tests with:

`pnpm --filter @workspace/scripts exec tsx --test ../artifacts/chipforge/diagnostics/trace.test.ts`

Also typecheck the mobile package and export iOS JavaScript with diagnostic mode
enabled. These checks do not execute the app on an iPhone. Device/native crash
behavior and storage survival through a real iOS abort require the new
TestFlight build.
