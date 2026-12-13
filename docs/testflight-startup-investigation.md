# Chip Forge SI: TestFlight startup crash investigation

## Scope and limits

Inspected the original workspace's application manifests, lockfile declarations and installed dependency versions, JavaScript entrypoints, root providers and first-route initialization, native iOS project, release scripts, historical build configuration, shared API transport, and attached crash/simulator artifacts.

No application code, dependencies, configuration, credentials, certificates, or publishing settings were changed. No Preview test, reinstall, native build, Codemagic job, signing operation, or upload was initiated.

The separate publishing copy is not accessible in this workspace. Its reported changes cannot be independently verified here. Current source is not proof of the source or environment packaged into an already-installed TestFlight build.

## Executive conclusion

The strongest explicit fatal-error evidence is an invalid Clerk publishable key in archived native simulator runs. Both devices terminated with that error. Their exception-reporting stack closely resembles the TurboModule path in build 79, but that resemblance does not establish that build 79 or the latest TestFlight binary received the same invalid configuration.

A second concrete issue is contradictory architecture settings in the local generated iOS project: its runtime Info.plist disables the New Architecture, while app.json and CocoaPods properties enable it and Reanimated 4 requires it. The native directory is Git-ignored and the historical pipeline regenerates it, so this local inconsistency must not be presented as a confirmed defect in the shipped binary.

The precise cause of the currently installed build remains unproven. Resolving it requires an attributable original exception message, or inspection of the matching packaged binary and build inputs—not another Preview check.

## 1. Framework and architecture

Installed versions:

| Component | Version / configuration |
| --- | --- |
| Framework | Expo SDK 54, Expo 54.0.37 |
| React Native | 0.81.5 |
| React | 19.1.0 |
| Navigation | Expo Router 6.0.24 |
| JavaScript engine | Hermes in native Podfile properties |
| Animation | Reanimated 4.1.7 and Worklets 0.5.1 |
| Authentication | @clerk/expo 3.7.3 |
| Purchases | react-native-purchases 10.4.4 |
| Keyboard integration | react-native-keyboard-controller 1.18.5 |
| Native entry | Swift ExpoAppDelegate / ExpoReactNativeFactory |
| Device architecture | ARM64; physical crash evidence confirms ARM-64 |
| Intended app identity | com.chipforgeai.app |
| Local native deployment target | iOS 17.0 in Podfile properties and Xcode settings |

This is a native React Native application, not a web page wrapped in a WebView. Its intended configuration is the New Architecture: Fabric/TurboModules with Hermes.

However, “intended architecture” and “architecture of each shipped binary” are not interchangeable. app.json enables the New Architecture, Podfile.properties.json enables it, but the local native Info.plist contains RCTNewArchEnabled=false. React Native 0.81's RCTIsNewArchEnabled() reads this Info.plist value at runtime. The native delegate uses that function.

The attached historical archive log contains RCT_NEW_ARCH_ENABLED=1 compiler settings. That proves how that archive's relevant native code was compiled, not the runtime plist value of every later upload.

## 2. What the historical crash evidence proves

### Physical-device reports

Available reports include builds 73, 74, 78, and 79:

- Builds 73/74: SIGABRT on com.facebook.react.ExceptionsManagerQueue.
- Builds 78/79: SIGABRT on com.meta.react.turbomodulemanager.queue, including ObjCTurboModule::performVoidMethodInvocation.
- The reports inspected do not expose an actionable original exception reason beyond abort() called.

These are application aborts. These reports do not show a launch-watchdog termination, memory-pressure termination, or code-signature rejection as their recorded termination reason.

A TurboModule exception frame does not identify the failing application module. React Native's fatal JavaScript error reporting can itself travel through this path.

### Explicit native-console error

Archive: attached_assets/0_chipforgeai_2_artifacts_1791842664147.zip

Members:

- startup-check/iphone/app-stderr.log
- startup-check/ipad/app-stderr.log

Both contain:

> ExceptionsManager.reportException raised an exception: Unhandled JS Exception: Error: @clerk/clerk-js: The publishableKey passed to Clerk is invalid.

Their result records report process exit within approximately two/three seconds. This is a demonstrated startup failure with an identifiable cause in those simulator builds.

This evidence must not be relabeled as a successful device test or as conclusive attribution of a different release's crash.

Other archived simulator attempts failed to verify launch, had entitlement-related problems, or were rejected with CODESIGNING / Taskgated Invalid Signature. Those are invalid or incomplete test environments, not successful launch evidence and not evidence that the TestFlight binary has an invalid signature.

## 3. Concrete startup/configuration findings

### A. Authentication initialization can escape the app's error boundary

Source: artifacts/chipforge/app/_layout.tsx, especially lines 29–30 and 119–127.

ClerkProvider wraps the custom ErrorBoundary, rather than being inside it. A synchronous initialization/render failure in ClerkProvider is therefore outside this boundary. Static imports also execute before the boundary mounts.

An invalid bundled key can fail at this early point, consistent with the explicit archived native error. Preview success does not verify the key in a release bundle.

Current Metro configuration calls configureClerkBuild(), which validates key syntax using the installed Clerk parser before bundling. It selects CLERK_PUBLISHABLE_KEY before EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY. This is a current safeguard, not proof that prior uploads used it or that a syntactically valid key belongs to the correct production instance.

### B. Conflicting local architecture flags

Sources:

- app.json: newArchEnabled=true.
- ios/Podfile.properties.json: newArchEnabled="true".
- ios/ChipForgeAI/Info.plist: RCTNewArchEnabled=false.
- react-native/React/Base/RCTUtils.mm: runtime architecture decision reads Info.plist.

Reanimated 4 requires the New Architecture. KeyboardProvider imports the native animation-dependent path during root initialization. A binary actually built and launched with these conflicting settings would be an unsupported configuration.

Important qualification: ios/ is Git-ignored. The historical Codemagic configuration performs a clean native regeneration before compilation. Whether Replit's particular upload preserved, excluded, or regenerated these local files cannot be established from this filesystem alone. This is a verified local inconsistency and conditional release risk, not a proved shipped cause.

### C. Development and release do not share one environment setup path

Development script explicitly supplies the development backend domain and maps the managed Clerk key to the public Expo variable.

scripts/build.js starts Metro with its own selected domain, Clerk key, and Clerk proxy mapping. It is a different path from the Xcode native embedding script.

Native Release uses an embedded main.jsbundle through Expo's export:embed / React Native Xcode bundling path; Debug uses Metro. Metro configuration supplies Clerk validation/mapping, but does not universally require EXPO_PUBLIC_DOMAIN.

The root layout only sets an API base URL if EXPO_PUBLIC_DOMAIN is present. A missing domain can leave relative API URLs unusable in native requests. This is a functional release risk; the current request error handling does not establish it as the immediate process-abort cause.

eas.json contains a production backend domain, but it is not proof that Replit Expo Launch uses that profile. The supported Launch flow manages its own build process; repository guidance explicitly distinguishes it from eas.json consumers.

The legacy release-environment validator is invoked by codemagic.yaml, not by every possible release path. A passing check in that pipeline does not certify a different builder's inputs.

Environment inspection exposed presence/masking metadata only. No key plaintext was retrieved, and masked output was not treated as proof of an invalid placeholder in a shipped app.

### D. Diagnostic and normal startup are different

index.js selects a diagnostic root only when EXPO_PUBLIC_DIAGNOSTIC_BUILD="1"; otherwise it starts Expo Router normally. index.web.js directly starts Expo Router.

The historical native archive workflow sets the diagnostic flag to "1", whereas its simulator-check workflow sets "0". Current shared settings show "0"; eas.json also specifies "0" for its production profile.

Those are distinct startup paths. The flag embedded in each installed upload has not been established. A diagnostic-shell result cannot certify the normal release.

### E. Freshly generated iOS deployment targets need independent evidence

The local native project uses iOS 17.0; ClerkExpo's podspec requires iOS 17.0. Its Google Sign-In pod declares a lower target.

The currently installed Clerk config-plugin implementation handles Google URL schemes and Android packaging; it does not itself set an iOS deployment target. app.json does not independently declare the target through a build-properties plugin. The legacy pipeline explicitly fixes generated CocoaPods deployment targets.

Consequently, local native target settings or merely listing the Clerk plugin do not prove a freshly regenerated project receives the same targets. A mismatch is principally a pod-resolution/compilation issue, not an established explanation for an already-installed application abort.

### F. RevenueCat is a native-only difference, but is not a demonstrated earliest crash

Current code skips native purchases in web/Expo Go and initializes the SDK lazily after a signed-in account has a subscription query session. JavaScript initialization errors flow through promises handled by React Query.

An actual native exception cannot necessarily be caught by a JavaScript try/catch. Nevertheless, there is no available crash message identifying RevenueCat, and the user's launch failure predates the later billing additions. Missing purchase configuration should not be declared the cause of a fresh signed-out launch without evidence.

### G. Splash handling contains an unhandled rejection path

preventAutoHideAsync() is called without a rejection handler. hideAsync() records a rejection and rethrows it from an otherwise unobserved promise. The font-loading gate does handle font errors, so a failed font load alone is not configured to hold the splash forever.

These promise paths warrant awareness, but no available log attributes the installed crash to splash handling. They are not sufficient grounds for a speculative rewrite.

## 4. Dependency findings and exclusions

The installed React/React Native pair matches Expo SDK 54's bundled expectations. Reanimated 4.1.7 satisfies the SDK's ~4.1.1 range and its declared React Native peer range includes 0.81. Worklets 0.5.1, Keyboard Controller 1.18.5, Screens 4.16.0, and SecureStore 15.0.8 match the examined SDK expectations.

The Babel preset automatically adds the Worklets plugin when installed. A missing explicit plugin in babel.config.js is not, by itself, a demonstrated defect here.

No evidence supports disabling the New Architecture while retaining Reanimated 4.

Several packages use version ranges and many runtime packages are declared as devDependencies. Native bundling depends on the actual frozen lockfile/install behavior; a production-only install could fail to build. That does not by itself explain a successfully bundled, installed app abort. The legacy workflow uses a frozen lockfile.

The native app delegate loads the expected main bundle in Release. The checked native update settings disable Expo Updates, so there is no evidence here for a failing remote OTA update as the launch cause.

Camera/microphone usage strings and other examined native settings do not establish a permission-related launch termination. No launch-time camera/microphone access was identified in the inspected startup path.

The empty source entitlement file is not the signed product's final entitlement set; signing adds entitlements. It is not sufficient evidence to diagnose TestFlight keychain failure.

## 5. What is still needed to prove the current installed cause

1. Match the currently crashing TestFlight build number and bundle identity to its full physical-device crash report. A newer report must not be silently attributed to the old original or numbered listing.
2. Recover the original exception text/JavaScript fatal message for that build. Build 79's exception-rethrow stack alone does not supply it.
3. If the matching release artifact is available, inspect its final Info.plist architecture value, linked module versions, embedded bundle/startup flag, and production domain/auth configuration without exposing key values. Match symbols and source maps to that exact binary, not a new local export.
4. Inspect the publishing copy separately before claiming its safeguards are present in an uploaded binary.

The Apple certificate quota blocks producing a replacement build; it does not itself explain the recorded SIGABRT in the already-installed builds. No certificate should be revoked as a crash diagnosis.

## Recommended disposition

Do not change design, swap libraries, disable architecture, replace authentication, rotate credentials, or change subscription settings based on these findings alone.

Prioritize attribution of the current release's original fatal error. The existing archived invalid-Clerk-key exception provides a specific, evidence-based hypothesis to compare against that release. Keep the local architecture conflict as a separate, serious packaging check rather than conflating it with a confirmed physical-device root cause.
