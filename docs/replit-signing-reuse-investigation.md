# Replit Expo Launch: existing signing credential investigation

Date: November 29, 2026

## Current result

There is a documented credential-reuse route worth pursuing in the existing
Replit Expo Launch workflow. It is not yet verified for this app's account:

1. Use the existing Expo project selected by the Replit Launch wizard.
2. Check whether that project's Expo-managed credentials already contain a
   usable distribution signing identity for the correct Apple team.
3. If not, Expo documents dashboard import of an existing signing identity and
   provisioning profile. This needs the matching `.p12`, its password, the
   `.mobileprovision` file, and sufficient access to the selected Expo account.
4. Return to the same Replit Launch session and verify that it can select the
   identity and an appropriate profile for `com.chipforgeai.app`.

This is a candidate solution, not a successful repair. In particular, access to
the Replit-managed Expo account's credentials dashboard has not been established.
An Apple-portal certificate alone does not establish that the identity is
available to that Expo account. The historical encrypted backups' unknown
passwords remain a separate obstacle if those backups are required.

## Actions actually completed

- Read the existing signing investigation and current app configuration.
- Queried the supported Expo Launch log tool. This original workspace returned
  a successful iOS workflow with no retained failure logs. That result does
  **not** describe the separate publishing copy's certificate failure.
- Read Replit's actual upload documentation rather than relying on its search
  assistant's generated answer.
- Inspected Launch's publicly served browser application code, without calling
  internal APIs, replaying requests, or changing the service.
- Verified the public Launch demo and its credential help documentation.
- Used a secure user sign-in handoff to access Replit.
- Opened the existing publishing copy at
  `https://replit.com/@loveaarb/New-Chip-Forge-SI-1`.
- Opened its Launch dialog and inspected **Use existing**.
- Found one listed Expo project named **Chip Forge SI**, with the displayed
  identifier `replit-private-f3f86a57-bc69-424f-9ae6-93ad5ee15945`.
  The displayed identifier alone does not establish its Expo owner or underlying
  Expo project UUID.
- Selected that existing project, which advanced to **Sign in with Apple**.
- Requested an Apple sign-in handoff. Its result was `superseded`, so Apple
  sign-in and the current browser state after that request are **unverified**.
  No authenticated Apple inspection or state-changing continuation followed.
- Subsequently recovered in a fresh browser and completed Replit and Apple
  sign-in through user handoffs. Opened **Use existing** at **Choose Apple app**
  and verified that **Chip Forge SI — `com.chipforgeai.app`** is present,
  separately from the numbered `app.replit.chipforgesi` duplicate.
- The user confirmed that the displayed Apple team `VTHK4B7KZQ` is theirs.
- Before selecting the original app, the remote-browser notebook reset again.
  The browser worker reported no supported reconnection handle. Current login
  and wizard state cannot be verified. The original app was not selected and
  its signing options remain uninspected. Repeated sign-in recovery has not
  produced credential evidence.
- The user subsequently supplied
  `attached_assets/0_Screenshot_2026-11-29_154754_1795996085896.png`.
  It shows **Configure Apple certificates → No distribution certificates found**
  with only **Create new certificate** visible. The provisioning profile section
  requires a distribution certificate first; **Continue** appears disabled.
  No import or existing-certificate selector is visible. The cropped screen
  does not independently show the selected bundle ID or team.
- This screenshot establishes a missing discoverable signing identity in the
  current Launch setup, not the absence of certificates in Apple's portal.
  A fresh documentation search did not establish an accessible managed-account
  import interface; its generated denial of import support is not primary-source
  evidence and does not override Expo's documented dashboard import capability.

No new Expo or Apple app was created. No credentials were imported, modified,
revoked, or deleted. No profile was changed. No build, upload, publication,
purchase, or Apple review submission was started. Application files were not
changed.

## Primary-source evidence

### Executed local-tool and configuration checks

After the user authorized active repair attempts:

- Inspected the app package, static app configuration and existing `eas.json`.
  The native bundle ID remains `com.chipforgeai.app`. No verified credential
  association correction was found in those files, and none was guessed.
- Executed `pnpm dlx create-launch@0.4.1 --help` and
  `pnpm dlx create-launch@0.4.1 login --help`. The exposed commands cover
  Launch URL creation and login/logout/whoami, not signing credential import,
  selection or synchronization.
- Executed `pnpm dlx create-launch@0.4.1 whoami --json`: exit status 1,
  with no authenticated identity returned.
- Used the supported secret-existence check: neither `EXPO_TOKEN` nor
  `REPLIT_EXPO_SESSION_SECRET` was present. No secret values were accessed.
  No session was repurposed as a token.
- Retrieved the supported Expo Launch logs again: this original workspace still
  returned the older successful iOS workflow without logs, not the copy's
  credential-setup failure.
- Reopened the existing publishing copy in a fresh remote browser to attempt
  the live supported reuse/settings route. Replit sign-in was required.
  The secure user handoff timed out, leaving authentication unverified.
  No app selection, credential mutation, build or upload followed.

These were executed checks, not a signing repair. No EAS CLI command or
standalone Launch source upload was run. No application or dependency files
were changed because no supported signing fix had been established.

### November 30 authenticated browser continuation

- Resent secure access at the user's request. Replit sign-in succeeded; the
  user landed in the original workspace. Navigated to the existing publishing
  copy without changing the original workspace.
- Reopened the existing Launch setup, selected its existing Expo project,
  and completed Apple authentication through a second user handoff.
- The browser worker reported clicking the existing `com.chipforgeai.app` row
  and advancing to signing. The later screen did not expose the recorded
  bundle ID, so destination verification remains required before any build.
- The live signing screen again showed no distribution certificate and no
  visible import, synchronization or credential-management control.
- Actively opened `https://expo.dev/` in a separate tab to test whether the
  authenticated Launch session also provided dashboard access. It did not:
  the Expo homepage showed **Log in / Sign up**, with no signed-in account.
  The `/accounts` URL returned a not-found page and did not expose credentials.
- No manual login to the managed account was attempted. No credential change,
  new app/project, build, upload or payment was performed.

### Replit explicitly documents automatic reuse

#### Original project's successful-publish surface

After another secure Replit handoff, inspected the original project's
Publishing Overview, settings, App Store card and publish history:

- The App Store card's **Manage settings** opened an external App Store Connect
  listing-management page, not a signing-credential view. No Apple login was
  attempted on that page.
- No signing identity, export or sharing control was found on the inspected
  Replit surfaces.
- Opened **Sync RevenueCat to App Store Connect** far enough to inspect its
  form, then cancelled. It requests an App Store Connect API `.p8` key and
  identifiers, not a distribution certificate or profile. Nothing was submitted.
- Also clicked the separate publish-history **Manage App Store settings**
  button to verify its destination rather than infer it: it opened the same
  external App Store Connect distribution page. No Apple login followed.

No original-project deployment, app-association change, signing change or
build was started. These checks did not recover a usable signing identity.

Source: https://docs.replit.com/build/mobile-upload-ios

The **Configure Apple certificates** step says:

> Launch selects a valid distribution certificate and provisioning profile
> automatically, or creates new ones if none exist yet.

The same page documents **Use existing** for the Expo project and Apple app,
and says subsequent uploads retain project, Apple account, app and certificates.
This establishes that reuse is an intended Launch capability. It does not prove
that an arbitrary identity in Apple's portal is accessible to the selected
Expo account.

### Launch itself points to pre-generated credential import

The public client served by `https://launch.expo.dev/demo/ios` was inspected.
Its distribution certificate component:

- Looks for a certificate associated with the selected Expo project.
- Displays a certificate when supplied or suggested by that lookup.
- Otherwise displays **No distribution certificates found** and
  **Create new certificate**.
- Contains special handling for `APPLE_CERTIFICATE_MAXIMUM_REACHED`.
- Links **Manually configure existing distribution certificates** to:
  https://docs.expo.dev/app-signing/apple-developer-program-roles-and-permissions/#uploading-pre-generated-apple-credentials

The historical failing session returned `APPLE_CERTIFICATE_MAXIMUM`, not the
longer code handled specially in the current public client. This difference
does not prove a bug caused the signing failure; it may affect which help UI
is displayed. The historical session and current public client are not proven
to be the same version.

The inspected certificate component has no file-upload or certificate-type
selector. Its displayed label **iOS Distribution** is not proof that the backend
requests Apple's `IOS_DISTRIBUTION` enum. The backend implementation and actual
Apple request were not exposed by this inspection.

### The linked Expo page documents a dashboard route, not just a CLI

Source:
https://docs.expo.dev/app-signing/apple-developer-program-roles-and-permissions/#uploading-pre-generated-apple-credentials

The page says Developer-or-higher Expo account members can add pre-generated
credentials in the dashboard:

**Select project → Project settings → Configuration → Credentials**

It explicitly requires the `.p12` and `.mobileprovision` files and the
distribution certificate password.

This is the strongest newly established reuse mechanism because Launch's own
certificate-limit UI links to it. It is not evidence that this project's
Replit-managed Expo identity grants the user dashboard access, or that credentials
can be transferred between Expo accounts through Replit.

The documentation-search assistant gave contradictory answers about imports
and once included irrelevant website TLS quotas. Those generated claims were
not treated as evidence. The underlying Replit page and Launch-linked Expo
page are the sources used here.

## Answers to the requested investigation areas

| Area | Established | Still needs verification |
| --- | --- | --- |
| Existing certificate reuse | Launch intends to reuse a valid certificate/profile; its UI looks up credentials for the selected Expo project. | Which usable private key that project's account controls; whether the original app's identity is present. |
| Underlying workflow | Replit opens Launch with an Expo project, Apple authentication, app selection, then certificate/profile setup. | Server-side selection filters, account scope, and underlying Apple error. |
| Certificate type/quota | Current public client recognizes a certificate-maximum condition. | Actual requested certificate enum and Apple's rejection details. No type-switch workaround has been proved. |
| Provisioning profiles | Automatic profile reuse is documented. Dashboard import of an existing profile is documented by Launch-linked Expo help. | Whether the original profile is accessible, valid, and matched to the selected certificate and exact app. |
| Replit-specific correction | The existing copy can open its wizard and select its existing Expo project without creating another project. | Whether that session can discover an already-stored identity or access the documented import route. |
| Alternate trigger/interface | Public standalone Launch entry points exist, but that does not establish a supported way to repair Replit's session or access its managed credentials. | No verified alternate Replit control bypassing certificate setup was found. No alternate session was created. |

## Why no project configuration was changed

The current original workspace retains `com.chipforgeai.app`. Its local
`extra.eas.projectId` is empty, but the live publishing copy's wizard nevertheless
lists an existing Expo project. That is insufficient evidence that setting a
guessed ID would repair credential discovery.

Replit's managed publishing flow does not use the project's `eas.json` as its
build configuration. Adding a local credentials source, changing that profile,
or placing signing keys in the repository would not establish that Launch uses
them. No such workaround was applied.

The original workspace's built-in publishing association is historically tied
to a different Apple app. Its prior successful workflow must not be used as
proof that the correct original listing is selected in the publishing copy.

## Exact continuation point

1. Resume the existing publishing copy's Launch dialog in a stable browser.
   The remote-browser session is currently unavailable; using the user's own
   browser and a screenshot avoids another repeated remote sign-in.
2. Select the verified existing **Chip Forge SI — `com.chipforgeai.app`**
   under the user-confirmed team `VTHK4B7KZQ`. Stop on any identity mismatch.
3. Inspect the certificate/profile step without requesting another certificate.
4. If Launch finds an existing identity, compare the certificate metadata and
   profile's intended app/team before approving any signing change.
5. If it finds none, establish whether Launch's selected Expo project offers
   authorized access to the documented dashboard credential settings.
6. Only with the owner's explicit approval, and only if the required usable
   files/password and account permissions are available, import/associate
   existing credentials through that supported interface.
7. Verify that this same Replit session passes credential setup for the intended
   app. Do not claim success merely because the import completes.
8. A replacement build/upload needs the user's publishing action and any
   required cost approval. Installed-release startup verification remains
   separate from getting signing unstuck.

If the managed account cannot expose the documented import path, the unresolved
platform question is specific: how to register/associate an existing signing
identity in **this session's Expo credential store**. The current evidence does
not justify concluding that all Replit-supported reuse is impossible, nor
claiming that dashboard import is already available to this account.
