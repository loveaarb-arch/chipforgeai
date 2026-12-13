# App release investigation — Redacted status report

> **REDACTED SHARING COPY:** App and project names, bundle identifiers, backend address, other-app names, certificate expiry dates, build numbers, project-specific configuration names, internal document paths, and a private usage limit have been replaced with labels. Removed values are not embedded or recoverable by unblurring this file. Generic provider names, error codes, technical findings, and unresolved risks remain so the report stays useful. These details may still be confidential; this is not a guarantee of anonymity. Use the private original for exact identity/certificate matching, never these placeholders.

**Prepared:** November 28, 2026  
**Purpose:** A detailed status report for the owner and anyone continuing the investigation.  
**Overall status:** No corrected physical-device TestFlight release has been demonstrated. Apple signing is the immediate replacement-build blocker. The startup fix reported in the separate publishing copy has not been verified in an installed replacement binary.

## 1. Read this first

There are **two separate problems**, plus release-readiness checks:

1. **The already-installed iPhone app fails at startup.** There is explicit evidence of an invalid Clerk authentication configuration in one physical-device diagnostic build and archived simulator runs. That does not prove the cause of every other failing build.
2. **Expo Launch cannot currently get past distribution-certificate setup.** Its certificate endpoint returned HTTP 400 with `APPLE_CERTIFICATE_MAXIMUM`. That blocks building/uploading a replacement through the selected publishing route. It does not explain the earlier installed-app crashes.
3. **A replacement still needs release and store verification.** Correct source code, passing synthetic tests, a successful build, and a successful upload are different milestones. None alone proves that the normal installed app opens, authenticates against the correct accounts, and handles paid access correctly.

**Bottom line:** We found useful evidence, but did not unblock signing or demonstrate a corrected installed release. The owner did not miss a step in the browser investigation; the response simply did not expose the details needed to select a safe signing repair.

## 2. Scope, evidence, and limitations

This report combines:

- The existing original-workspace report, `[INTERNAL STARTUP REPORT]`.
- Screenshots and facts discussed in this conversation, including physical-device diagnostic evidence, Apple certificate screens, and the failed Network request.
- Durable project instructions and previously documented findings.
- The workspace documents `[INTERNAL DATA-PROTECTION REPORT]` and `[INTERNAL BILLING REPORT]`, for broader readiness issues.

### Evidence labels used here

- **Observed:** Visible in supplied evidence or previously inspected material documented in the investigation.
- **Reported:** Supplied by the owner, another Agent, support history, or an existing project document; not independently reproduced in this report.
- **Unverified:** An outcome that still needs evidence from the appropriate environment or exact release.
- **Conditional risk:** A real source/configuration concern that is not established as the shipped crash cause.

### What this report does not claim

- It is not a new full audit of every source file, production service, or Apple account.
- The separate publishing copy is not accessible from this original workspace. Its current contents, environment, credentials, and uploaded output have not been independently inspected here.
- An earlier document's description of current source is historical evidence, not a guarantee that those files or dependencies are unchanged today.
- No new native build, upload, purchase, certificate operation, production migration, or deployment was performed to prepare this report.
- Closing browser tabs does not undo the one certificate revocation already performed.
- The owner's statement that they turned everything off is not evidence that hosting, billing, subscriptions, or all remote sessions were disabled.

## 3. Required identity and instructions that must be preserved

These constraints remain part of the work:

| Area | Requirement |
| --- | --- |
| Apple destination | The original **[APP NAME]** listing, bundle ID **`[ORIGINAL BUNDLE ID]`**. |
| Original backend | Preserve **`[BACKEND URL]`** as the intended existing backend; this is not a newly verified deployment-status check. |
| Accounts | Preserve the existing production account system and account continuity. |
| Purchases | Preserve RevenueCat, the existing subscription products, existing customer entitlements, and approved pricing. |
| Publishing route | Use Replit's built-in Expo Launch. |
| Codemagic | Do not initiate builds, tests, or other account usage there. The owner withdrew permission because of charges. |
| Design and behavior | **“DO NOT CHANGE MY APP DESIGN OR THE WAY IT WORKS.”** A startup investigation is not permission to redesign or silently change normal flows. |
| Certificates | No further revocation is approved. The prior approval was specific to the [REVOKED CERTIFICATE EXPIRY] certificate. |
| Spending | No paid operations or customer charges without separate authorization. |
| Review | No Apple review submission is approved by this report. |

The workspace/project name **“[PUBLISHING COPY]”** and a numbered Apple listing are not interchangeable identities. A copy can have a numbered project name while still needing to target the original Apple bundle ID. Verify the actual destination rather than relying on the visible name.

## 4. Original workspace versus publishing copy

### Original workspace

This chat is in the original project. It contains the historical investigation document and the original application's source and associated services.

Previously recorded support findings said the original project's built-in Apple publishing association targeted `[OTHER LISTING BUNDLE ID]`, while the intended original Apple listing uses `[ORIGINAL BUNDLE ID]`.

**Meaning:** Merely editing a local bundle identifier is not evidence that a remote publishing association changed.

### Separate publishing copy

Support previously offered a project-copy route with **Use existing** during its first Apple setup. The owner has been working in the separate project called **[PUBLISHING COPY]**.

The recent certificate error was shown in that publishing flow. However:

- This chat cannot inspect the copy's current files or remote configuration.
- The copy's intended Apple destination must still be verified from its actual publishing selection/build metadata.
- A link opening a numbered Apple listing is not authorization to switch the product to that listing.
- The copy Agent's reported fixes are not equivalent to proof about a hosted release or installed app.

**Status:** The copy provides a working place to reach Expo Launch setup, but successful continuity to the intended uploaded binary remains unverified.

## 5. Startup failure: what we know

### 5.1 Physical-device diagnostic evidence

**Observed in supplied screenshots:** [DIAGNOSTIC BUILD] showed Clerk rejecting a backend hostname passed as its publishable key. The value was the application's backend hostname, not a valid Clerk publishable key.

This establishes a concrete authentication-configuration failure for **that diagnostic build**.

It does **not** establish:

- That every earlier or later build contained the identical value.
- That the currently installed failing binary is [DIAGNOSTIC BUILD].
- That the copy's latest source was packaged into any installed binary.
- That correcting only key syntax is enough to preserve the original production accounts.

### 5.2 Archived simulator evidence

The existing investigation documented iPhone and iPad simulator stderr logs containing:

> ExceptionsManager.reportException raised an exception: Unhandled JS Exception: Error: @clerk/clerk-js: The publishableKey passed to Clerk is invalid.

The recorded processes exited within approximately two to three seconds.

**What worked:** Those runs produced an explicit fatal message instead of only an abort stack.

**Limit:** Simulator evidence is attributable to those simulator builds. It cannot automatically certify or diagnose a different physical-device upload.

### 5.3 Physical-device crash reports

The original investigation examined reports for multiple historical builds (numbers redacted):

- [EARLIER BUILD GROUP] aborted on `com.facebook.react.ExceptionsManagerQueue`.
- [LATER BUILD GROUP] aborted on `com.meta.react.turbomodulemanager.queue`, including `ObjCTurboModule::performVoidMethodInvocation`.
- Those inspected reports did not expose an actionable original exception reason beyond the abort.

The reports were application aborts, not recorded evidence of a launch-watchdog timeout, memory-pressure kill, or TestFlight signature rejection.

**Important:** The TurboModule frame identifies an exception/reporting path, not necessarily the failing library. React Native can report a fatal JavaScript error through that native path.

**Still missing:** An exact match between the currently failing installed build, its bundle ID, its original exception message, and its packaged release inputs.

### 5.4 What the owner has reported

The owner reports repeated startup failure across builds. That history is important, but the available evidence does not prove one identical root cause across every build.

The launch problem also predates later billing additions. RevenueCat or usage billing must not be declared the original cause without relevant crash evidence.

## 6. Startup fix reported by the copy Agent

The copy Agent reported a release guard that:

1. Requires `[RELEASE MODE FLAG]=1`.
2. Requires a dedicated `[DEDICATED RELEASE KEY VARIABLE]`.
3. Validates the value using the installed Clerk parser.
4. Keeps the API/backend domain separate from the Clerk key and proxy configuration.
5. Passed 13 tests using synthetic inputs.

### What this would address

If present and executed on the real native Release path, this should reject the demonstrated hostname-as-key mistake before shipping another binary.

### What remains unverified

- Whether the copy still contains exactly that implementation.
- Whether Expo Launch's actual Release build invokes the guard.
- Whether the required flag and dedicated key are available in that build environment.
- Whether the supplied key belongs to the correct production authentication instance.
- Whether the intended original backend and proxy are bundled correctly.
- Whether diagnostic mode is disabled for a normal release.
- Whether the actual hosted/published source checkpoint contains the fix.
- Whether a replacement binary opens and signs in on a physical iPhone.

**Assessment:** A specific, plausible preventive fix was reported. It is not yet an independently verified end-to-end fix.

Do not print key contents to establish any of these facts. Validate format, environment selection, and instance ownership without exposing credentials.

## 7. Other startup and packaging findings

These are checks to resolve against the **actual replacement build**, not reasons for speculative changes.

### 7.1 Contradictory local architecture settings

The original investigation found:

| Location | Recorded value |
| --- | --- |
| `app.json` | `newArchEnabled=true` |
| Generated CocoaPods properties | `newArchEnabled="true"` |
| Local generated `Info.plist` | `RCTNewArchEnabled=false` |

The examined application used Expo SDK 54 / React Native 0.81 and Reanimated 4. Reanimated 4 requires the New Architecture.

**Verified finding:** The local generated native project was inconsistent.

**Not proven:** That the same contradictory plist shipped in the failing TestFlight binary. The native directory was ignored/generated and historical builds regenerated it.

Do not “fix” this by disabling the New Architecture while retaining the incompatible animation stack. Check the generated and packaged release product first.

### 7.2 Development and native Release use different configuration paths

The investigation documented different environment setup paths for development, scripts, and native Xcode bundling.

Potential effects:

- Preview can work while native Release contains the wrong Clerk configuration.
- A missing native backend domain can leave relative API calls unusable.
- A value present in an `eas.json` profile does not establish that Expo Launch consumed it.
- A historical Codemagic validator does not certify Replit's actual native build inputs.

**Status:** Release configuration needs verification on the selected builder. A backend-domain problem is not by itself a demonstrated cause of the recorded abort.

### 7.3 Error-boundary coverage

The original investigation found Clerk initialization outside the custom app error boundary. Static import errors can also occur before a React error boundary mounts.

**Meaning:** A startup configuration error can terminate before the normal app-level fallback appears.

**Limit:** Adding a fallback would not establish correct auth configuration or fix a native abort. No redesign or error-suppression change is authorized by this observation.

### 7.4 Diagnostic mode versus normal startup

Historical builds used a diagnostic flag in some paths and normal Expo Router startup in others.

**Required:** Establish what the flag was in the exact binary being tested. A successful diagnostic shell does not prove the normal app starts.

### 7.5 iOS deployment target

The examined Clerk native SDK required iOS 17. Local generated settings used iOS 17, but that alone did not prove a fresh generation under another builder would match.

**Status:** Build compatibility check, not an established explanation for an already-installed runtime abort.

### 7.6 Other hypotheses not supported as root causes

The previous investigation did not establish:

- RevenueCat as the earliest failing component.
- Missing explicit Worklets Babel configuration as a defect; the examined preset handled it.
- A camera/microphone permission termination.
- A failed remote Expo OTA update as the cause.
- Empty source entitlements as proof of the final signed app's entitlements.
- Splash promise handling as the recorded fatal error.
- A general React/React Native version mismatch in the examined installation.

These exclusions do not guarantee all functionality works. They mean there was no evidence supporting those explanations for the specific crash.

## 8. Signing and certificate blocker

### 8.1 Visible Launch state

The owner supplied Expo Launch screenshots showing:

- **Configure Apple certificates**
- **No distribution certificates found**
- A **Create new certificate** control
- **Apple maximum distribution certificates reached. Manually register one of the certificates with Expo, or remove one certificate.**
- A disabled **Continue** control

This is before a replacement native build has been demonstrated.

### 8.2 Exact Network result

The successful targeted capture found:

| Item | Observed result |
| --- | --- |
| Request name | `certificate` |
| HTTP status | `400` |
| Error type | `ServiceError` |
| Error code | `APPLE_CERTIFICATE_MAXIMUM` |
| Message | The same maximum-distribution-certificates message shown by Launch |
| Expanded `meta` | Help-link label and URL only |

Other `certificate` requests returned HTTP 200. A successful status on another request did not mean the overall signing step succeeded.

### 8.3 What this proves

- The failure is represented by the publishing/signing service as a certificate-limit error.
- The visible UI message is backed by a failed certificate request.
- This response does not contain a more detailed Apple exception in the expanded metadata inspected.

### 8.4 What this does not prove

- Whether Launch requested `IOS_DISTRIBUTION` or `DISTRIBUTION`.
- Which Apple quota or certificate category prevented the operation.
- Whether the code is a direct Apple error or a mapped classification.
- Which existing certificate Launch can access with its matching private key.
- Why Launch did not reuse the existing certificate associated with the intended app.
- That another revocation would unblock the operation.
- That the UI's generic “register with Expo” instruction corresponds to an available credential-import path in this particular Replit session.

**Conclusion:** We identified the exact error code, but did not obtain the missing signing details or a verified remedy.

## 9. Certificate history and current known inventory

### 9.1 The one approved revocation

The owner explicitly approved the risks and revoked the **Distribution — All certificate expiring [REVOKED CERTIFICATE EXPIRY]**, after checking profiles.

Apple screenshots confirmed its removal.

**Outcome:** Launch refresh and creation attempts still failed. Revocation did **not** unblock publishing.

This was a permanent operation. Approval for that certificate is **not** approval to revoke another one.

### 9.2 Remaining certificates at the last inspection

This is a historical snapshot, not a fresh Apple-account query:

| Certificate category / expiry | Recorded associations |
| --- | --- |
| iOS Distribution — [OTHER APP A CERTIFICATE EXPIRY] | Both [OTHER APP A] profiles |
| iOS Distribution — [OTHER APP B CERTIFICATE EXPIRY] | Both [OTHER APP B] profiles; one profile was invalid |
| iOS Distribution — [OTHER LISTING CERTIFICATE EXPIRY] | [OTHER APP LISTING] |
| Distribution — All — [ORIGINAL-APP CERTIFICATE EXPIRY] | Original `[ORIGINAL BUNDLE ID]` profile |

**Especially important:** Do not revoke the [ORIGINAL-APP CERTIFICATE] associated with the original app without a new evidence-based proposal and informed approval.

### 9.3 Apple certificate-type screen

The Apple creation screen showed:

- **iOS Distribution** disabled because its maximum had been reached.
- **Apple Distribution** still selectable.

That difference is relevant, but does not establish which type Launch requested. It is not sufficient evidence to prescribe another deletion or manual certificate creation.

The Apple Pay agreement warning seen elsewhere was not established as related to this failure.

### 9.4 Why an existing certificate is not automatically reusable

Certificate validity and team match alone do not establish access to its private key. A signer needs the matching usable signing material.

We have not established which existing credentials this Launch session actually controls.

## 10. Existing signing backups and credentials

The owner found two password-protected `[SIGNING BACKUP].p12` backups from Codemagic.

**What worked:** Existing backup files were located.

**What did not work:** Their passwords were unknown, and saved Codemagic signing credentials were inaccessible. Usable signing material was not recovered for Launch.

An `AuthKey` private-key file was also found. It was considered likely to be an Apple API `.p8` key, not the password for a `.p12` backup.

These credentials have different purposes. Finding an API private key does not unlock a certificate backup or prove it can sign the app.

No password guessing, key disclosure, credential upload, or additional Codemagic usage is authorized.

## 11. Browser investigation: detailed record

### First capture

The first list kept changing because background requests continued arriving. It contained requests such as:

- `graphql`
- telemetry/logging
- a request named `token`

We paused Network collection and examined top-level GraphQL field names:

- `updateUserSitePresence`
- `syncReplArtifacts`
- `currentUser`
- another `updateUserSitePresence`

**Outcome:** These were not the certificate result. Their HTTP 200 statuses did not establish that signing worked.

The owner later clarified that the publishing copy was the relevant tab. Recording in the original project's tab was a possible explanation for the unrelated traffic, but the initial tab location was not independently proven.

### Correct publishing page and fresh capture

The owner opened the actual Expo Launch certificate screen in the copy.

The instruction to reload caused the owner to repeat setup. That consequence was not explained in advance. It cost time and should not be repeated as a generic diagnostic step.

The subsequent recording captured the failed `certificate` request and allowed inspection of its safe error fields.

### Final result

**Worked:** Correctly identified HTTP 400, `ServiceError`, and `APPLE_CERTIFICATE_MAXIMUM`.

**Did not work:** Did not reveal the requested certificate type, Apple's underlying detailed reason, or the available credential-reuse route.

**What should stop:** No further random GraphQL inspection, repeated reloads, or repeated create-certificate attempts without a specific new reason.

### Privacy assessment

The screenshots inspected did not visibly expose a password, private signing key, session-token value, or certificate contents.

- A row named `token` is not itself a disclosed token.
- Some URLs showed browser-visible service identifiers/logging parameters.
- The owner subsequently covered values and shared field names or a specific error code.
- No HAR export, full header dump, cookies, or request payload was needed.

This is a limited visual assessment, not a guarantee about all information outside the supplied screenshots. Nothing observed justified rotating passwords or revoking certificates as a privacy response.

## 12. Attempts and outcomes at a glance

| Attempt / investigation | Useful result | What did not succeed / remaining limit |
| --- | --- | --- |
| Examine physical crash stacks | Established application abort/reporting paths | Did not identify the original exception for every build |
| Inspect archived simulator logs | Found explicit invalid-Clerk-key fatal messages | Does not certify a different installed upload |
| Physical diagnostic [DIAGNOSTIC BUILD] | Exposed backend-hostname-as-key configuration failure | Does not prove all other builds share it |
| Copy Agent's release guard | Reported parser validation, separated configuration, 13 synthetic tests | Not independently verified in the copy or an installed release |
| Inspect local architecture | Found contradictory generated settings | Shipped binary settings remain unproven |
| Historical simulator diagnostics | Some produced useful fatal logs | Other attempts had blank screens, entitlement/signing failures, or launch-verification gaps |
| Search for old signing backups | Located two `.p12` files | Unknown passwords; no usable Launch credential recovery |
| Inspect `AuthKey` file purpose | Distinguished likely API key from certificate-backup password | Did not unlock the `.p12` files |
| Inspect Apple certificate/profile associations | Recorded dependencies and original-app certificate | Did not identify a proven safe additional deletion |
| Revoke [REVOKED CERTIFICATE] | Apple confirmed removal | Launch still blocked |
| Refresh Launch / retry creation | Confirmed persistent failure | Did not advance to build |
| Inspect Apple creation choices | Observed iOS Distribution at maximum while Apple Distribution remained selectable | Does not prove Launch's requested type |
| Copy Agent requests Launch logs | Reportedly found a session | No iOS workflow or underlying signing request/error detail |
| Generic documentation/search wording | Explained general selection/create flow | Did not settle type, quota, or session-specific credential-import capability |
| Initial Network inspection | Confirmed unrelated requests | No signing evidence |
| Targeted Network inspection | Confirmed exact failed endpoint/error classification | No underlying Apple detail or repair |
| Turning off/closing the pages | Stopped further manual investigation | Does not resolve signing or reverse revocation |

## 13. Broader readiness issues already documented

These are separate from the immediate certificate blocker. The following are **documented workspace claims and open verification items**, not a new production audit.

### 13.1 Customer-data protection and paid access

`[INTERNAL DATA-PROTECTION REPORT]` describes authenticated server-side access checks, account-linked RevenueCat verification, encryption, reduced logging, and other protections.

Important remaining limitations in that document:

- Workspace changes do not automatically update the published backend or installed app.
- Production data backfill is separate from development backfill.
- Production backfill requires an approved maintenance procedure; it must not be run automatically.
- Encryption-key changes require a migration plan to preserve existing data.
- Real purchases, restores, refunds, revocations, and account-switching behavior need appropriate store/device evidence.
- Existing anonymous purchases may need restoration under the correct account.
- Account deletion and a hosted, legally reviewed privacy policy remain separate work.

**Privacy expectation gap:** The owner does not want AI companies to receive their or customers' data. The document says necessary content is still sent through Replit to an external AI provider. Best-effort filtering, encryption at rest, and disabled request storage are not the same as no external processing. This must not be described as fully satisfying a no-external-processing requirement.

**Review/testing tension:** The documented production access gate intentionally rejects sandbox/Test Store access for ordinary accounts. A controlled Apple/TestFlight test and review strategy is still needed. Do not solve that by granting global free access or weakening production verification.

### 13.2 Usage billing activation

`[INTERNAL BILLING REPORT]` states that usage billing remains disabled pending native store readiness and authenticated refund-webhook verification.

It records product/catalog work and focused development verification, but explicitly does not establish production activation or successful native purchases.

Documented items still requiring appropriate verification/approval include:

- Apple product approval and actual storefront availability.
- All three consumable packages in the installed app.
- Correct original Apple app and RevenueCat identity.
- Authenticated webhook delivery and refund handling.
- Native pending/cancelled purchases and restore behavior.
- Production schema, publication, and billing activation as separate approved actions.
- Owner-facing browser interactions that were not covered by the earlier browser pass.

The document contains approved commercial terms and nontrivial limits, including quarterly token allowances, a [INTERNAL OUTPUT LIMIT] per-call ceiling, included/extra FPGA builds, and separate input-token and AI-cost overage rules. Those can affect functionality and customer disclosure. Preserve the approved policy rather than silently simplifying it during the startup fix.

This report does not verify current live prices or claim every existing subscriber's price changed. Native localized store pricing remains authoritative.

### 13.3 iPad readiness

The project snapshot lists an iPad launch-confirmation task waiting for input.

The archived iPad simulator failure is not proof of a successful physical-iPad release. Normal launch and relevant iPad behavior still need evidence before a readiness claim.

### 13.4 Task-state caution

The supplied snapshot also listed a proposed customer-data/paid-access task, while workspace documents describe some implementation. Those facts are not automatically consistent or inconsistent: documents may describe unmerged, unpublished, or separately completed work.

Do not treat an old task state as production evidence, create duplicate work, or mark anything accepted without checking the current task and deployment state when implementation resumes.

## 14. What remains, in dependency order

This is a status/dependency explanation, **not authorization to execute a new project plan**.

### A. Establish a supported signing route in the publishing copy

Need evidence of either:

- Launch successfully reusing an appropriate existing certificate with usable matching credentials; or
- A supported certificate-creation/credential-recovery path that does not damage other apps.

Missing facts are the actual requested certificate type, detailed rejection context, and credential access. Do not infer them from the generic error.

**Completion evidence:** The correct copy can proceed past certificate/profile setup for the intended original Apple app without unauthorized revocation or identity changes.

### B. Verify the copy's actual release configuration

Confirm the reported guard runs on the real release path; correct production authentication instance, backend, and proxy are selected; normal startup is selected; and the final native architecture/iOS target settings are coherent.

**Completion evidence:** Value-safe checks tied to the source/build inputs actually used by Launch—not just synthetic tests or Preview.

### C. Produce and upload an authorized replacement

Use Replit Expo Launch, preserve `[ORIGINAL BUNDLE ID]`, and record the actual version/build and destination from the publishing output.

**Completion evidence:** A new processed TestFlight build on the intended original listing.

This report does not authorize starting that operation.

### D. Verify the installed normal app

Install the exact replacement on the owner's physical iPhone and establish:

- Normal startup reaches the real application, not merely a diagnostic shell.
- Correct-account sign-in works.
- The original backend is reachable.
- Existing account/data continuity is preserved.
- Sign-out and signed-out startup do not abort.
- A relevant iPad check is completed before claiming iPad readiness.

If it still fails, obtain that exact build's original exception or attributable native console/crash evidence rather than returning to generic library swaps.

### E. Complete production/store readiness separately

Resolve paid-access/testing strategy, applicable data-protection rollout, store products/webhook/restore checks, privacy/account-deletion obligations, and any separately approved usage-billing activation.

**Completion evidence:** Environment-specific records, not assumptions from local documents.

### F. Apple review only after authorization

The owner has not authorized review submission through this report.

## 15. What not to repeat

- Do not revoke more certificates speculatively.
- Do not delete the original-app [ORIGINAL-APP CERTIFICATE] simply because it is visible.
- Do not rerun creation or reload the setup repeatedly hoping for a different result.
- Do not ask the owner to inspect unrelated telemetry/GraphQL traffic again.
- Do not ask for HAR files, tokens, cookies, private keys, passwords, or full request dumps.
- Do not repeat an empty Launch-log search without a reason to expect new evidence.
- Do not use Codemagic or initiate paid work.
- Do not create a third app/listing to bypass identity problems.
- Do not change account providers, library stacks, subscription identities, prices, or normal UI as a crash hypothesis.
- Do not call Preview, a parser test, a live simulator process, or a successful archive “fixed on TestFlight.”
- Do not suppress original errors to make a diagnostic process look healthy.
- Do not suggest the same generic support referral as though it were a newly discovered technical fix. If escalation is chosen, the concrete unresolved questions are already listed here.

## 16. Concise handoff for another Agent

> Work only on the owner's explicitly authorized next action. The original workspace is not the publishing copy “[PUBLISHING COPY].” Preserve the original Apple listing `[ORIGINAL BUNDLE ID]`, existing backend/accounts, RevenueCat/products/pricing, and normal design/behavior. Use only Replit Expo Launch for an approved native build; no Codemagic usage, paid operations, or review submission.
>
> Startup: physical diagnostic [DIAGNOSTIC BUILD] showed a backend hostname passed as Clerk's publishable key. Archived iPhone/iPad simulator runs also explicitly failed with invalid Clerk key errors. Other physical crash reports expose React Native exception/abort paths without proving the same original cause. The copy Agent reported a dedicated release-key guard and 13 synthetic tests; source/build integration, correct production instance, and installed-device success remain unverified.
>
> Signing: Launch shows no distribution certificates, maximum reached, Continue disabled. The owner already approved and revoked only Distribution—All expiring [REVOKED CERTIFICATE EXPIRY]; Apple confirmed removal, but Launch stayed blocked. No additional revocation is authorized. [ORIGINAL-APP CERTIFICATE EXPIRY] remains associated with the original app. Apple allowed choosing Apple Distribution while iOS Distribution was at maximum, but Launch's requested type is unknown.
>
> Browser diagnostics are exhausted for the inspected response: `certificate` HTTP 400, `ServiceError`, `APPLE_CERTIFICATE_MAXIMUM`; `meta` contains only a help link. It does not identify certificate type, detailed Apple rejection, or usable private-key access. Other GraphQL rows were presence/artifact/user background activity. Do not repeat that hunt or reload the owner through setup again.
>
> Two password-protected `.p12` backups were located, but passwords were unknown; an AuthKey `.p8` is not the backup password. Copy Launch logs reportedly contained a session but no iOS workflow. No replacement build has been demonstrated. Keep signing, startup attribution, app identity, and broader production/store readiness as separate evidence questions.

## 17. Final assessment

**What worked:** We obtained concrete invalid-authentication evidence, identified a local packaging risk, clarified app-identity constraints, mapped the known certificate associations, and captured the exact Launch certificate error without needing signing secrets.

**What did not work:** We did not get a corrected installed release, did not unblock signing by revoking the one approved certificate, did not recover usable backup credentials, and did not obtain the underlying Apple request details from Launch logs or the browser response.

**Most important remaining uncertainty:** There is no verified route past signing yet, and no physical-device confirmation that the copy's reported release fix reaches the intended normal TestFlight app.

**Current safe stopping point:** Leave the remaining certificates and app configuration unchanged. The evidence is recorded; the owner does not need to reopen the browser investigation or repeat the same steps.
