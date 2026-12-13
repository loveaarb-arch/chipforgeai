# Usage billing: activation and verification

## Status

The billing policy remains **disabled** until native store readiness and the
authenticated refund webhook are verified. Development database tables exist.
Apple products were manually configured by the owner; the three identifiers
have been linked to dedicated packages in RevenueCat's existing current offering.
No production database schema, deployment, billing activation or customer charge
was changed by this update.

RevenueCat catalog registration is not proof of Apple approval or live worldwide
availability. Input-token, build, and retail processing-credit products must all
be verified in the installed app before activation. Automatic Replit-style metered
card billing is not implemented; the app uses customer-approved Apple consumables.

## Approved packs and localized prices

| Store identifier | Fixed credit per purchase | U.S. base price |
| --- | --- | --- |
| `chipforge.input_tokens_100` | 100 input tokens | $5.99 |
| `chipforge.builds_2` | 2 FPGA builds | $1.99 |
| `chipforge.processing_credit_599` | 599 USD retail processing-credit cents | $5.99 |

These supersede the former five-cent input/build rates. Apple displays the
localized one-time purchase price, including different USD prices in different
storefronts. Never require currency USD or compare local prices to the U.S.
base price. Fixed credits come from the verified Apple SKU, not FX conversion
or client-supplied amounts. Subscription entitlement mappings remain unchanged;
consumables do not unlock subscription access.

## Commercial policy that must not drift

- Subscription billing is monthly. Display the localized store offering rather
  than promising that an existing subscriber's price changed to $12.99.
- Included tokens are **50,000 input plus 50,000 output every three months**, anchored to
  the persisted server-verified original eligibility start, in UTC. January 31
  clamps to April 30 and returns to July 31. Monthly renewal does not refill it.
- Included input does not roll over. Purchased input does not expire. An active
  verified subscription is still needed to spend purchased input.
- Extra input is sold in **100-token packs at a USD $5.99 U.S. base price**.
  Apple sets localized prices. This is not a per-message or per-thousand price.
- Instructions, code, context, history, and background/safety calls count.
  Provider reasoning is part of completion/output, not another charge.
- Each AI call allows **500 output tokens including reasoning**. This ceiling
  also applies while monitoring. Incomplete responses fail explicitly without
  applying truncated designs. It can severely limit code generation.
- **10 included builds per monthly billing period**, no rollover. Extra builds
  come in **2-build packs at a USD $1.99 U.S. base price**, never expire, and
  are used after included builds.
  Each build has a five-minute deadline; there is no aggregate runtime quota.
- **USD $3 AI provider cost per user per monthly billing period** is included.
  Above that, retail AI credit is consumed at **$2 per $1 of AI cost**.
  Warn at 80% including reservations. Unfunded overage is blocked before dispatch;
  existing purchased credit may fund continuation without a new checkout each call.
  AI credit never expires. There is **no app-wide AI spending cap**.
- Both extra-input charges and AI overage apply when both allowances are exhausted.
  For illustration, a new 100-input-token pack ($5.99 U.S. base) plus a new
  processing-credit pack ($5.99 U.S. base) totals $11.98 before any local
  differences. The latter adds $5.99 retail credit, covering $2.995 provider
  cost, and its unused balance never expires. Explain both before checkout;
  do not charge a stored card.
- **1 GB retained private storage (1,000,000,000 bytes)** and **100 MB downloads
  every three months (100,000,000 bytes)**. Purchases do not raise output,
  storage, download, or per-call limits.
- The verified creator-only exemption and identified-account SDK isolation
  remain in place; ordinary accounts cannot use owner APIs.

## Owner-controlled readiness checklist

1. Review the customer-facing terms and the three approved packs above.
2. With explicit approval, configure **Apple consumable** products in the
   existing Chip Forge app at the approved U.S. base prices above. Do not alter the
   current subscription identifiers or create products for another app.
3. Enter each existing store identifier, credit type, and immutable quantity in
   the owner policy editor. A different quantity or type needs a new identifier,
   including after a mapping is removed and later re-added.
   Server catalog validation requires the approved SKU and immutable credit
   quantity in the existing app's active Apple consumable catalog. Indicative
   RevenueCat prices are not authoritative storefront quotes. StoreKit supplies
   the native localized price and purchase sheet; the server independently
   verifies transaction identity, account ownership, status and environment.
4. Configure a high-entropy `BILLING_WEBHOOK_TOKEN` using the workspace secrets
   flow in the intended environment. Configure RevenueCat's Authorization
   header as `Bearer <that secret>` and the actual published API endpoint
   `/api/billing/revenuecat`. Obtain the published URL through Replit's
   publishing tools; a development domain is not a production URL.
5. Verify webhook delivery and production catalog availability. Only then set
   the non-secret `BILLING_STORE_VERIFIED_AT` to the verification timestamp.
   The activation gate checks its presence; it is an owner's attestation, not
   an automatic App Store review/readiness check.
6. Review the agreed budgets shown above, mapped products for all three credit
   types, the exact 500-token output maximum, and the double-charge disclosure.
   Confirm activation separately. Prior policy settings migrate to the agreed
   defaults with enforcement disabled and review cleared; paid balances, manual
   expenses and scenarios are preserved. No schema migration is needed for
    these JSON-ledger fields. Legacy settings install the approved mappings with
    enforcement disabled; existing balances, events and previous immutable
    fulfillment definitions are retained.
7. Validate native store behavior in a deliberately isolated test environment.
   This API intentionally fulfills **production** Apple transactions only;
   sandbox, family-shared, test-store, fake, or pending transactions cannot
   mint live balances. Do not weaken production verification just to make a
   sandbox test pass.
8. Production schema application, publishing, and activation each remain
   separate approved actions. Do not automatically enable the policy during a
   build or migration.

## Accounting and reconciliation

The database serializes mutations in a consistent order: global configuration
record, account balance, then event. This protects balances across API
instances. It favors financial correctness over high write throughput; verify
contention before attempting large-scale rollout.

Every dispatched model call reserves a conservative text-byte input bound,
output cap, and maximum reviewed AI cost. Automatic SDK retries are disabled.
Only authoritative provider usage settles those reservations. Multiple calls
within a user action are each recorded, including safety work. Such an action
can consume safety tokens before a later call is blocked; no saved design is
replaced until its corresponding generation succeeds.

An unknown provider result retains its reservation and appears in owner
reconciliation. There is no timeout-based token refund. Owner-entered provider
evidence is explicitly labelled manual; it is not represented as a fetched
provider invoice. A provider result exceeding the bound disables billing and
suspends model dispatch for review, rather than allowing unmetered free calls.

Production purchases are re-fetched server-side, uniquely keyed by Apple
transaction identifier, and associated with one app account. Refund-first
events become durable tombstones. Refunds of spent quantities can produce an
internal input/build/AI-credit deficit that blocks unfunded usage; this is not a monetary debt
or an automatic charge.

FPGA records include accepted attempts, failed/interrupted status, stage/wall
duration, encrypted-object bytes, and JSON download payload bytes. Rejected
pre-start attempts do not consume an accepted-build allowance. The existing
isolation remains mandatory. Tools have a total five-minute deadline; builds
reserve six minutes for conservative runtime accounting, not an additional
customer runtime quota. Stale interrupted builds retain a conservative full
reservation charge, clearly not a measured CPU/RAM invoice.

Ambiguous artifact-upload failures retain storage reservations and appear as
unresolved artifact events; investigate object metadata before any manual
repair. Never clear those reservations merely to make another upload fit.
Recorded storage starts with this implementation, not a fabricated backfill of
legacy private files. Download counts are response payload bytes, not a
complete App Storage transfer invoice.

These app budgets do not cap unrelated Replit account charges, Agent usage,
baseline hosting/database charges, or all infrastructure charges.

## Financial display provenance

- Observed: server-recorded usage since metering began and verified production
  top-up transactions. Model costs use reviewed rates and remain estimates.
- Subscription revenue: hypothetical unless a separate verified revenue feed
  is configured. RevenueCat purchase gross is not an Apple payout.
- Manual invoices: dated owner entries; credits are separately classified.
  Manual entries are not silently subtracted again from shared forecasts.
- Forecasts: six combinations of 1 / 100 / 10,000 users, with no extra purchase
  versus purchasing required input plus 1,000 extra tokens per user, extra builds
  at $0.05 each, and AI overage credit at twice provider cost. Demand is
  cumulative across the three-month cycle. A no-purchase scenario stops at
  remaining included input, not an invented monthly allowance.
- Example shared budgets and CPU/RAM/storage rates are assumptions, not measured
  expenses or a profit guarantee. Taxes, timing differences, memberships and
  other excluded fees must be considered independently.

## Repeatable checks

From the workspace:

```sh
pnpm --filter @workspace/api-spec run codegen
pnpm --filter @workspace/api-server run typecheck
pnpm --filter @workspace/chipforge run typecheck
pnpm --filter @workspace/scripts exec tsx --test \
  ../artifacts/api-server/src/lib/billing/domain.test.ts \
  ../artifacts/api-server/src/lib/billing/ledger.test.ts
```

The ledger test uses temporary account identifiers in the **development**
database, restores the prior settings in `finally`, and removes its own
records. Never point it at production or run it while users are exercising
development billing. It performs no real provider calls or store purchases.

Covered cases include quarterly/monthly boundaries, leap/end-of-month dates,
concurrent reservations, idempotent settlement, retained unknown usage,
refund-first and duplicate purchases, account ownership, monetary arithmetic,
storage/download limits, and provider-overrun suspension.

Native checkout, pending/cancelled store prompts, and real store refund
delivery have not been demonstrated by these unit/database checks.

The focused browser pass verified signed-unpaid paywall terms, usage/catalog
API responses, ordinary-user owner-API denial, and unsigned-request denial.
The helper could not establish the existing verified owner's identity, so it
did not verify the signed-owner screens or owner UI save/expense interactions.
No test role/exemption was added and no real store purchase was made.

The updated-policy pass confirmed all agreed API defaults, disabled checkout,
both-charge disclosure, and ordinary-user owner denial. A missing 500-token
per-call paywall disclosure was then corrected and checked directly in source.
The existing web-only screen-width guard rejects widths below 480 px; this was
not changed as part of billing. Native/tablet verification remains necessary.

A separate development-only service/handler check verified the actual creator
through Clerk, executed the financial aggregation and six forecasts, changed
and restored a scenario, and created/deleted its own manual expense. This
confirms the backend save paths, not the unverified browser interactions.
`artifacts/api-server/src/lib/billing/checkOwnerRoutes.ts` accepts an existing
verified owner ID; it refuses production and an enabled billing policy. Do not
run it alongside configuration edits.
