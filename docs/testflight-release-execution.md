# TestFlight release execution status

## Stage 1: implemented and checked, publication pending

The existing publishing copy is:
https://replit.com/@loveaarb/New-Chip-Forge-SI-1

The copy's actual production-input check failed before the correction. Its
dedicated release-key input was present but matched neither a production nor
development publishable-key prefix. No value was revealed.

Compared the original published iOS bundle's valid production key with Clerk's
supported `publishableKeyFromHost` result for the original backend. The
comparison passed; only booleans were logged. The original API already uses
the same SDK hostname mapping.

Through the copy's editor, corrected its release helper and adjacent tests:

- Release now explicitly resolves the original backend's production Clerk key
  through the supported mapping, rather than consuming the malformed legacy
  dedicated input. No secret was changed or rotated.
- Retained the original backend and Clerk proxy and disabled diagnostic startup.
- Preserved the Metro native-bundling hook, app identity, users, subscription
  configuration and design.

Checks executed **in the publishing copy**:

- Release-helper tests: 9 passed.
- Actual configured-input check: release guard passed, production key selected,
  original backend/proxy selected, diagnostics disabled.
- Shared-library and mobile TypeScript checks: passed.
- Native iOS `expo export:embed`: passed; bundle, source map and assets generated
  in an ignored output directory.

Also corrected and checked the original workspace's generic release-environment
handling: explicit backend is not overwritten by the asset-serving host, missing
or swapped release configuration fails before packaging, and a hosted build
cannot reuse an unverified running Metro server. The original workspace's
production `EXPO_PUBLIC_DOMAIN` was set to its verified existing backend.
Its 22 checks, mobile typecheck, iOS export and native embedding passed.

The existing production backend health check and Clerk proxy returned HTTP 200.
Preview rendering was checked, but is not physical-device verification.

## Current gate: publish the corrected copy's source checkpoint

The copy's last confirmed live publication predates these edits. Prepared its
Publishing view and requested a user-initiated republish. That handoff timed out.
A read-only check afterward could not confirm that publication started or
succeeded. Do not claim the corrected source is live or automatically retry it.

The user must initiate the republish in the **copy**, not the original workspace.
Replit Expo Launch consumes the published source checkpoint; saved editor changes
alone do not establish the next build's inputs.

## Stages 2–4 remain open

- The existing signing blocker is unresolved. No certificate or profile was
  created, imported, revoked or changed.
- No replacement native archive, App Store Connect upload or TestFlight build was
  produced during this work.
- No App Store review was submitted.
- Physical-iPhone installation, launch, sign-in and normal functionality remain
  unverified. Notify the user when a replacement is actually available for that
  test; only their physical-device result can close the final stage.
