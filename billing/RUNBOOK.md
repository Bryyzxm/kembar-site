# Billing operations

This runbook applies to the account based Worker in this branch. Do not run production commands as part of local verification.

## Environment separation

Keep three environments distinct:

- Local uses `wrangler.local.toml`, local D1 persistence, the DOKU sandbox API, and test-only secrets in ignored `.dev.vars`.
- Remote staging uses its own Cloudflare Worker name, D1 database, R2 bucket, DOKU Sandbox credentials and notification URL. Copy `wrangler.staging.example.toml`, replace every placeholder locally, and keep sales paused with checkout disabled until an end-to-end sandbox review is complete.
- Production uses the production account and production DOKU credentials. It must remain closed until a separate launch decision.

Never point local or staging config at the production D1 ID or R2 bucket. Do not copy production secrets into Sandbox.

## Provisioning

Run commands in a terminal. Do not place secret values in command history or share them in chat.

1. Create the staging Worker, D1 and R2 resources in the intended staging Cloudflare account.
2. Apply `schema.sql` to an empty staging D1. For an existing database, export a backup and apply only migrations absent from the migration ledger.
3. Save `DOKU_CLIENT_ID`, `DOKU_SECRET_KEY`, `ACCESS_SIGNING_KEY`, `RESEND_API_KEY` and `ADMIN_SECRET` as Worker secrets through Wrangler's secure prompt.
4. Configure the DOKU Sandbox notification URL as the staging Worker `/webhook/doku` endpoint. Confirm it from the merchant integration page.
5. Set `DOKU_METHODS_15M` to only Sandbox method identifiers whose checkout and expiry behavior have been observed. Empty is the safe setting.
6. Confirm `SALES_PAUSED=true`, `CHECKOUT_DISABLED=true`, and no opened batch. Run a dry-run and local tests before any staging deployment.

For local development, put fixture values in the ignored `billing/.dev.vars`. Use a separate signing key and test merchant from staging. Do not use real customer data.

## Sandbox payment acceptance

For each enabled method, create a single low-risk Sandbox order through the account checkout flow and record:

- checkout method displayed and selected;
- checkout due time and resulting expiry;
- redirect back to the Kembar payment status page;
- signed webhook delivery and resulting order state;
- duplicate webhook delivery behavior;
- DOKU status check and reconciliation result for a delayed notification;
- refund status and entitlement revocation.

Do not mark a method verified from a Back Office service list alone. DOKU Sandbox and production channel availability may differ. A paid Sandbox order does not verify production credentials or production delivery.

## Daily reconciliation

The scheduled Worker check moves stale pending payments into reconciliation. Review orders with `processing`, `reconciliation_required`, `amount_mismatch`, or a non-empty `review_reason` against DOKU's authoritative order status and amount. Retry status checks only through the Worker flow. A late payment must not grant access until its amount, reference, order and remaining slot are verified. Record the operator decision in the admin audit log.

Do not manually mark an order paid based only on the browser return URL. The signed webhook or authoritative status check is the payment evidence.

## Backups, migrations and rollback

Before any remote migration, export D1 to a private operator-controlled location:

```sh
npx wrangler d1 export <staging-database> --remote --output <private-backup-path>
```

Apply migrations in numeric order, once each. Verify account, legacy order/license, inventory and reservation counts before moving traffic. Keep the export and previous Worker deployment available through the observation window.

For a code regression, roll back the Worker deployment after checking that the previous code understands the current schema. For bad data, stop checkout and webhook changes, restore into a separate database first, verify it, then switch the binding deliberately. Do not run destructive SQL against the active database as a rollback shortcut.

## Secret rotation

- DOKU: rotate the key in the matching Sandbox or production Back Office, update both Worker secrets, then verify a signed Sandbox checkout and notification before retiring the old key.
- Access signing: provision a matching key pair as a coordinated server and desktop release change. Keep the private key only in Worker secret storage. Ship only the public key in the desktop package.
- Resend: rotate the API key, update the Worker secret and verify delivery through an owned test inbox.
- Admin: rotate the independent admin secret, update the operator's local secure store, and verify that ordinary account sessions cannot call admin routes.

Never print secret values while verifying them. Check only whether a secret is present and whether a signed request succeeds.

## Release and R2

Build macOS with a public Ed25519 key file and Windows with `-BillingPublicKey`. Both packages must contain `billing.pub` and the `cryptography` verifier. Use a fixture public key for packaging tests. Do not ship the signing private key.

Upload an installer only after installer checksum, clean install, onboarding, export, payment, review and platform signing checks are recorded. macOS also requires notarization. Windows requires hardware installation and payment review. Write the R2 object first, then publish a manifest entry with the matching size and SHA-256 and every required check true. Verify release listing and download checksum through staging.

## Recovery switches

To stop new checkout, set `CHECKOUT_DISABLED=true` and `SALES_PAUSED=true` in the target environment. Existing webhooks and reconciliation still need to process outstanding orders. Do not disable the notification endpoint to stop sales.

Keep the current batch closed until support, refund, notification and reconciliation flows have been reviewed. No production launch or customer transaction is part of this runbook.
