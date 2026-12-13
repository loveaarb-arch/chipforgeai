# Subscription identity and regression checks

RevenueCat uses the signed-in Clerk `userId`, not an email or the owner access
exception. No subscription is granted in web/Expo Go previews.

## Existing purchases

The SDK is initially configured **without** an `appUserID` to recover its
persisted identity from older releases. Its first `logIn(clerkUserId)` uses
RevenueCat's documented anonymous-alias rules. Do not replace that with initial
configuration using the Clerk ID: that can strand older anonymous purchases.
There is no automatic restore, receipt sync, or forced transfer.

If the target account already has an anonymous alias, RevenueCat may decline
to merge the old anonymous ID. Its purchases remain intact. The customer must
explicitly use **Restore purchases** on the purchasing store account while
signed into the intended Chip Forge SI account. Receipt ownership/transfer
conflicts follow the project's RevenueCat restore policy; errors are surfaced
instead of granting access. This change does not alter that remote policy.

## Sign-out and account switches

Sign-out closes the application subscription session, cancels/clears cached
queries, discards late store results, and removes mutation state. No SDK work
is permitted without an authenticated account. The SDK's last identified user
is left dormant deliberately: `logOut()` would create an anonymous user that
could acquire receipts and later alias them to a different account.
The next sign-in switches directly with `logIn(newClerkUserId)`, which does
not merge two identified accounts. All native work is serialized so an open
purchase/restore cannot complete against a newly selected SDK identity.

Reference: https://www.revenuecat.com/docs/customers/identifying-customers
(alias behavior, switching accounts, and custom-ID-only sign-out guidance).

## Automated regression check

From the repository root:

```sh
node --test scripts/revenuecat-identity.test.mjs
pnpm --filter @workspace/chipforge run typecheck
```

The tests exercise the production identity coordinator against a controlled
SDK boundary, including legacy migration, two devices, account switching,
login failure, cancellation, in-flight purchase/restore, and cache keys.
They do not prove StoreKit, Google Play, or remote dashboard configuration.

## Native sandbox checklist

Use an installed sandbox/TestFlight build, two non-owner Clerk test accounts
(A and B), and two devices. Do not use a real-money purchase.

1. Purchase as A. Check that the RevenueCat customer is A's Clerk ID and that
   the `pro` entitlement opens the app.
2. Sign into A on the second device: access should load without a second charge.
   Restore should also return the same entitlement.
3. Sign out on the first device and sign into B on the same store account.
   B must see the paywall, not A's entitlement. Use **Sign in with another
   account** on the paywall to sign out of B; return to A and confirm access.
   Verify this recovery option is also available when subscription lookup fails.
4. Upgrade an older installation with an anonymous sandbox purchase while
   signed into its intended account. Confirm the alias retains `pro`.
   If RevenueCat declines the alias because the account already has one,
   explicitly restore and verify the project's restore-policy outcome.
5. Cancel checkout, simulate a network failure during identification, and
   retry. Restore must remain available; no error should grant access.
6. If switching/signing out during a store sheet is possible, finish or cancel
   it: its result must not unlock the newly selected account.
7. Restore with no active purchase: show the explanatory message. A receipt
   conflict must show the SDK error, never unlock access.

Real native sandbox execution requires the installed build and store test
accounts; browser preview does not exercise these store operations.
