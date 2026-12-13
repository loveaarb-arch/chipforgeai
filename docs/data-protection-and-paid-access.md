# Data protection and paid access

## Access policy

- Every project route (including reads, edits, chat, generated files, versions and deletion) requires a verified Clerk session plus server-verified access.
- RevenueCat is queried through the existing Replit connector, using the authenticated Clerk user ID, never an ID supplied in request bodies.
- Only production App Store / Google Play subscriptions that grant the `pro` entitlement and have paid active or billing-grace status qualify. Test Store, sandbox, trials and promotional grants do not grant ordinary access.
- The existing creator-only verified-account exception remains. It is not available to other customers.
- Verification outages return 503, not free access. Missing payment returns 402. No positive entitlement cache is used on the server.
- Native purchases and restores wait for RevenueCat identity to match the current Clerk account. Account changes clear project/chat caches.
- The client rechecks server access every 30 seconds and when returning to the foreground. The server checks every protected request regardless of client state.

## AI processing boundary

External AI requests still send necessary design/code and user request content through Replit to OpenAI. Encryption at rest does not conceal that content from the processing service.

- The external-processing confirmation pop-up was removed at the creator's request. AI processing still uses the external service; the app does not manufacture or forward a consent acknowledgement.
- Recognizable emails, labeled phone numbers, SSN-shaped identifiers, private keys, bearer tokens and common credential patterns are removed from every model-bound text message. This is best-effort filtering, not detection of all personal/confidential information.
- At most four recent, non-blocked chat messages are included in architecture requests. Other generation requests use their required circuit/code context rather than account profiles.
- Provider request storage is disabled with `store: false`; account identifiers and provider metadata are not forwarded.
- Replit documentation states that model providers do not train on data sent through Replit-managed AI credentials. Zero data retention is documented for Enterprise organizations. This project has not established Enterprise ZDR eligibility or a separate contractual retention arrangement. Do not describe `store: false` as ZDR.
- Source: https://docs.replit.com/features/integrations/replit-ai-integrations

## Stored data and logging

- Designs use existing AES-256-GCM encryption. New chat text, project names/descriptions and version labels/notes also use authenticated encryption, with versioned envelopes and legacy read compatibility.
- The existing server-only `SESSION_SECRET` derives the key. Do not rotate it without an explicit re-encryption/key-migration plan: old encrypted data would become unreadable.
- The legacy backfill is repeatable, uses bounded transactional row locks, and logs counts only. The development database has been backfilled. Production is NOT backfilled by development changes.
- To run the development backfill:
  `pnpm --filter @workspace/scripts exec tsx ../artifacts/api-server/src/scripts/encryptLegacyData.ts`
- Do not run against production without a separate approved maintenance procedure. Never run an older backend against backfilled metadata/chat rows; old code would display ciphertext.
- Previously exported files, provider logs and database backups are not erased by this update.
- Logs exclude bodies, auth/cookie headers and raw provider/database exceptions. Client RevenueCat logging is reduced to errors.
- Responses are marked private/no-store. Request bodies and per-account request rates are bounded. The rate limiter is per process, not a distributed abuse-prevention service.

## Release and verification limits

These workspace changes do not change the published backend or installed iOS builds automatically. A coordinated backend publication and new mobile build are required. Existing anonymous purchases may require restoring while signed into the correct account.

Production sandbox rejection is intentional. Apple/TestFlight purchase validation still needs a separate controlled testing strategy; never add a global free-access or sandbox bypass to production to make review tests pass.

Real charged purchases, receipt transfers, refund/revocation propagation and native restore behavior require store-device testing. Browser tests and synthetic server tests do not establish those outcomes.

Account deletion and a hosted, legally reviewed privacy policy remain separate work. The current subscription gate does not substitute for those privacy obligations.
