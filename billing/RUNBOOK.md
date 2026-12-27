# Billing operations

This runbook applies to the account based Worker in this branch. Do not run production commands as part of local verification.

## Environment separation

Run all commands below from `billing/`. Specify the intended config file for every Wrangler command. The default `wrangler.toml` points at production D1 and the production DOKU API, even during a sales freeze. The scheduled reconciliation job runs independently of checkout.

- Local uses `wrangler.local.toml`, local D1 persistence, the DOKU sandbox API, and test-only secrets in ignored `.dev.vars`.
- Remote staging uses its own Cloudflare Worker name, D1 database, R2 bucket, DOKU Sandbox credentials and notification URL. Copy `wrangler.staging.example.toml` to `wrangler.staging.toml`, replace every placeholder locally and start closed. Store secrets separately from the config.
- Production uses the production account and production DOKU credentials. It must remain closed until a separate launch decision.

Never point local or staging config at the production D1 ID or R2 bucket. Do not copy production secrets into Sandbox.

| Environment | Website and allowed origin | Billing API | Download host |
|---|---|---|---|
| Local | `http://127.0.0.1:8779` | `http://127.0.0.1:8789` | Same as API |
| Staging | `https://staging.kembar.web.id` | `https://api-staging.kembar.web.id` | `https://download-staging.kembar.web.id` |
| Production | `https://kembar.web.id` | `https://api.kembar.web.id` | `https://download.kembar.web.id` |

Confirm DNS and TLS for each remote host before use. Route only `/v1/download/*` on the download host to the corresponding Worker. Keep the R2 bucket private. The production template proposes `kembar-production-installers`. Confirm the actual bucket name and access before deploying. A dry-run cannot establish that it exists.

## Provisioning

Run commands in a terminal. Do not place secret values in command history or share them in chat.

1. Create the staging Worker, D1 and R2 resources in the intended staging Cloudflare account.
2. Apply `schema.sql` to an empty staging D1. For an existing database, export a backup and apply only migrations absent from the migration ledger.
3. Use Wrangler's interactive prompt with `--config wrangler.staging.toml` to provision `DOKU_CLIENT_ID`, `DOKU_SECRET_KEY`, `ACCESS_SIGNING_KEY` (Ed25519 PKCS8 DER base64), `OTP_SECRET`, `RESEND_API_KEY`, `ADMIN_EMAIL` (lowercase) and `ADMIN_TOKEN`. Keep OTP and admin secrets independent. Verify Resend delivery from `login`, `hello` and `billing` at `mail.kembar.web.id` to an owned test inbox.
4. Plan the Sandbox notification endpoint `https://api-staging.kembar.web.id/webhook/doku`. After staging deployment, verify the merchant setting and check that `/health` on the staging API reports `production: false`. Confirm that the site sends account requests to this API and payment redirects land at `https://staging.kembar.web.id/payment/status/`.
5. Keep `DOKU_METHODS_15M` empty outside a controlled test window until each method has passed checkout and expiry testing. Never enable `LEGACY_CHECKOUT` on a deployed Worker.
6. Confirm `SALES_PAUSED=true`, `CHECKOUT_DISABLED=true`, and no opened batch. Run a dry-run and local tests before any staging deployment.

For local development, put fixture values in the ignored `billing/.dev.vars`. Use a separate signing key and test merchant from staging. Do not use real customer data.

## Sandbox payment acceptance

During an approved private staging test window, restrict the site and account API to testers while keeping the signed webhook reachable from DOKU. Confirm Sandbox credentials, separate D1 and correct staging hosts. Set `DOKU_METHODS_15M` to one candidate method available to the Sandbox merchant, set both `SALES_PAUSED` and `CHECKOUT_DISABLED` to `false` on staging only and open the first staging batch through admin. Confirm a quote of Rp149.000 before placing a fresh batch 01 order. Stop if any request points at a production billing host or real payment instrument.

For each method, use separate Sandbox orders for a simulated successful payment and for expiry without payment. Record the following without collecting secrets, OTPs or checkout URLs.

- checkout method displayed and selected;
- checkout due time and resulting expiry;
- redirect back to the Kembar payment status page;
- signed webhook delivery and resulting order state;
- duplicate webhook delivery behavior;
- DOKU status check and reconciliation result for a delayed notification;
- refund status and entitlement revocation.

Verify that the successful purchase shows a single entitlement and consumes one slot. Activate it on desktop, confirm a 365-day term and verify replay leaves the expiration unchanged. Verify an expired order grants no access and releases its hold after gateway confirmation. At the end of testing, including on failure, restore both switches to `true`, clear the method list, close the test batch and confirm `/v1/pricing` returns `can_buy: false`. Keep webhook processing and reconciliation available for outstanding orders.

Do not mark a method verified from a Back Office service list alone. DOKU Sandbox and production channel availability may differ. A paid Sandbox order does not verify production credentials or production delivery.

## Daily reconciliation

The scheduled Worker check moves stale pending payments into reconciliation. Review orders with `processing`, `reconciliation_required`, `amount_mismatch`, or a non-empty `review_reason` against DOKU's authoritative order status and amount. Retry status checks only through the Worker flow. A late payment must not grant access until its amount, reference, order and remaining slot are verified. Record the operator decision in the admin audit log.

Do not manually mark an order paid based only on the browser return URL. The signed webhook or authoritative status check is the payment evidence.

## Backups, migrations and rollback

Before any remote migration, export D1 to a private operator-controlled location:

```sh
npx wrangler d1 export <staging-database> --config wrangler.staging.toml --remote --output <private-backup-path>
```

Apply migrations in numeric order, once each. Verify account, legacy order/license, inventory and reservation counts before moving traffic. Keep the export and previous Worker deployment available through the observation window.

For a code regression, roll back the Worker deployment after checking that the previous code understands the current schema. For bad data, stop checkout and webhook changes, restore into a separate database first, verify it, then switch the binding deliberately. Do not run destructive SQL against the active database as a rollback shortcut.

## Secret rotation

- Rehearse DOKU key rotation in Sandbox and verify signed checkout and notification there. For production rotation, pause checkout, reconcile outstanding orders and update only the production Worker with the matching production credentials. Verify the production integration through an approved production check before resuming sales. Never send a production key to Sandbox.
- Access signing: provision a matching key pair as a coordinated server and desktop release change. Keep the private key only in Worker secret storage. Ship only the public key in the desktop package.
- Resend: rotate the API key, update the Worker secret and verify delivery through an owned test inbox.
- Rotate `ADMIN_TOKEN` in the Worker and the operator's secure store. Check that only the web account matching `ADMIN_EMAIL` with the new token can call admin routes.
- Rotate `OTP_SECRET` separately. Outstanding OTPs change with this key, so let existing challenges expire and verify fresh delivery and login after rotation.

Never print secret values while verifying them. Check only whether a secret is present and whether a signed request succeeds.

## Release and R2

Build macOS with a public Ed25519 key file and Windows with `-BillingPublicKey`. Both packages must contain `billing.pub` and the `cryptography` verifier. Use a fixture public key for packaging tests. Do not ship the signing private key.

Upload an installer only after installer checksum, clean install, onboarding, export, payment, review and platform signing checks are recorded. macOS also requires notarization. Windows requires hardware installation and payment review. Write the R2 object first, then publish a manifest entry with the matching size and SHA-256 and every required check true. Verify release listing and download checksum through staging.

Use `public/Kembar-<version>-<target>.<extension>` with lower-case hexadecimal `sha256` in object custom metadata. Allow macOS `.dmg` or notarized `.zip` and Windows `.exe` or `.msi`. Keep portable Windows test archives internal. Publish `public/releases.json` as an array, newest approved release first per platform. Include `file` (basename), `version` (three numeric components), `platform` (`macos` or `windows`), `released` (ISO date), `requirements`, `size` in bytes, `sha256` and `checks`. Set `signed`, `cleanInstall`, `redistribution`, `onboarding`, `export`, `payment`, `reviewed` and the platform check (`notarized` or `windowsHardware`) only after recording the corresponding evidence. Compare the downloaded bytes against the checksum from the build machine. Retain the previous object and manifest for rollback.

## Recovery switches

To stop new checkout, set `CHECKOUT_DISABLED=true` and `SALES_PAUSED=true` in the target environment. Existing webhooks and reconciliation still need to process outstanding orders. Do not disable the notification endpoint to stop sales.

Keep the current batch closed until support, refund, notification and reconciliation flows have been reviewed. No production launch or customer transaction is part of this runbook.

## Local DOKU Sandbox exercise

Use the billing worktree with Node 24, Python 3, Playwright Chromium and free loopback ports 8779 and 8789. The two Sandbox modes also need a graphical display, cloudflared, a Sandbox merchant with Checkout enabled and a VA method available to that merchant. The example uses BNI as an unverified candidate. These commands never deploy a Worker or update the merchant dashboard.

~~~sh
cd ~/kembar-billing-web/billing
export PLAYWRIGHT_BROWSERS_PATH="$HOME/kembar-billing-desktop/desktop/build/billing/browser"
node test/sandbox.mjs --rehearse
python3 test/configure-sandbox.py
node test/sandbox.mjs --sandbox VIRTUAL_ACCOUNT_BNI
node test/sandbox.mjs --sandbox-expiry VIRTUAL_ACCOUNT_BNI
~~~

- Rehearsal uses local fixtures for both DOKU and email. It checks the webhook over loopback including changed payloads and duplicate delivery. Its PASS cannot open a release gate.
- Run the Python helper once in a private terminal. Enter only the Sandbox Client ID and Sandbox Secret Key. The helper creates an owner-only, Git-ignored file named .dev.vars.sandbox and never replaces an existing file. If you previously configured .dev.vars, the runner accepts it only with owner-only permissions and an explicit DOKU_IS_PRODUCTION=false. Never use production credentials. Keep other development secrets separate.
- Each Sandbox run creates one disposable Rp149,000 order in Sandbox and an in-memory local database. A temporary Cloudflare Quick Tunnel exposes only an isolated POST /webhook/doku listener for that invoice. The site, login, admin and local inbox remain private. If the merchant restricts domains, use approved staging for the test. Preserve merchant restrictions.
- For the paid case, use the hosted page to generate a Sandbox VA. Use only that VA and the matching official Sandbox simulator tab. Verify the amount before simulating payment. Return to the original checkout and wait for the Kembar callback. The runner requires the matching signed webhook, one sold slot, signed Check Status after a minute, a desktop API login on the same account, a 365-day term, a valid signed grant and one receipt. Email is simulated. No desktop installer or real mail service runs in this test.
- The expiry case closes the hosted page without choosing a channel. It checks status 61 seconds after the provider deadline. A selected VA expiring, a delayed notification, a method switch and a provider refund each need separate evidence before release. Never retry an uncertain payment until the Sandbox order has been checked.
- The runner closes its listener, browser and tunnel when it exits. Sandbox orders remain visible at the provider. Keep only sanitized results and the method name in test reports. Checkout URLs, keys, signing material, VA numbers, OTPs and raw provider responses stay out of logs.
