# Billing operations

This runbook applies to the account based Worker in this branch. Do not run production commands as part of local verification.

## Environment separation

Run all commands below from `billing/`. Specify the intended config file for every Wrangler command. The default `wrangler.toml` points at production D1 and the production DOKU API, even during a sales freeze. The scheduled reconciliation job runs independently of checkout.

- Local uses `wrangler.local.toml`, local D1 persistence and no remote provider credentials. The local rehearsal supplies simulated DOKU and Resend in the Node test process.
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
3. Use Wrangler's interactive prompt with `--config wrangler.staging.toml` to provision `DOKU_CLIENT_ID`, `DOKU_SECRET_KEY`, `ACCESS_SIGNING_KEY` (Ed25519 PKCS8 DER base64), `OTP_SECRET`, `RESEND_API_KEY`, `ADMIN_EMAIL` (lowercase) and `ADMIN_TOKEN`. Keep OTP and admin secrets independent. Verify Resend delivery from `login`, `hello` and `billing` at `mail-staging.kembar.web.id` to an owned test inbox. Set `STAGING_EMAILS` to an exact, comma-separated list of verified tester inboxes.
4. Plan the Sandbox notification endpoint `https://api-staging.kembar.web.id/webhook/doku`. After staging deployment, verify the merchant setting and check that `/health` on the staging API reports `production: false`. Confirm that the site sends account requests to this API and payment redirects land at `https://staging.kembar.web.id/payment/status/`.
5. Keep `DOKU_METHODS_15M` empty outside a controlled test window until each method has passed checkout and expiry testing. Never enable `LEGACY_CHECKOUT` on a deployed Worker.
6. Confirm `SALES_PAUSED=true`, `CHECKOUT_DISABLED=true`, and no opened batch. Run a dry-run and local tests before any staging deployment.

For local development use `node test/sandbox.mjs --rehearse` or the browser suite. They generate a fresh signing key and test inbox. The optional live Sandbox rehearsal reads only Sandbox credentials from a private file. Do not use real customer data.

Provision exactly one row in `billing_environment` after checking the chosen database ID and applying its schema or missing migrations. The row uses `singleton=1` and `name` equal to `production`, `staging` or `local`. Route only the official site/API pair. The Worker rejects crossed hostnames, mode, webhook paths and database markers. Neither deployed Worker accepts checkout from localhost. Production and staging use separate sender domains, credentials and keys. Confirm R2 with a private object probe before enabling downloads.

## Sandbox payment acceptance

During an approved private staging test window, restrict the site and account API to testers while keeping the signed webhook reachable from DOKU. Confirm Sandbox credentials, separate D1 and correct staging hosts. Set `DOKU_METHODS_15M` to one candidate method available to the Sandbox merchant, set both `SALES_PAUSED` and `CHECKOUT_DISABLED` to `false` on staging only and open the first staging batch through admin. Confirm a quote of Rp149.000 before placing a fresh batch 01 order. Stop if any request points at a production billing host or real payment instrument.

For each method supported in Sandbox, use separate Sandbox orders for a simulated successful payment and for expiry without payment. Record the following without collecting secrets, OTPs or checkout URLs.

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

Use the billing worktree with Node 24, Python 3, Playwright Chromium and free loopback ports 8779 and 8789. Live Sandbox modes need a graphical display, a Sandbox merchant with Checkout enabled, an available VA method, and the dedicated HTTPS Sandbox ingress Worker. The ingress uses its own KV namespace and does not bind to the billing D1 database. Do not point this test at the production Worker or production D1.

~~~sh
cd ~/kembar-billing-web/billing
export PLAYWRIGHT_BROWSERS_PATH="$HOME/kembar-billing-desktop/desktop/build/billing/browser"
node test/sandbox.mjs --rehearse
node test/bni-browser.mjs
python3 test/configure-sandbox.py
# Get signed status for an existing runner checkpoint without creating a new invoice.
node test/sandbox.mjs --status
# Once prior Sandbox history is final and the BNI notification URL is confirmed:
DOKU_SANDBOX_PREVIOUS_FINAL=yes node test/sandbox.mjs --sandbox VIRTUAL_ACCOUNT_BNI 15
DOKU_SANDBOX_PREVIOUS_FINAL=yes node test/sandbox.mjs --sandbox-expiry VIRTUAL_ACCOUNT_BNI 15
~~~

The Sandbox runner accepts an optional payment window in minutes after the method code. Use 15 for the fast-flow baseline. A longer duration is only useful after the corresponding hosted Checkout behavior and provider deadline have been established. `billing/PAYMENT_CHANNELS.md` is the source of truth for per-channel activation, Checkout, window and refund evidence. Keep every unverified channel out of the active allowlist.

- Rehearsal uses local fixtures for both DOKU and email. It checks the webhook over loopback including changed payloads and duplicate delivery. Its PASS cannot open a release gate.
- Run the Python helper once in a private terminal. Paste the full Non-SNAP Client ID (BRN- or MCH-) and Secret Key from the same DOKU Sandbox account. Keep the original prefix. The prefix alone cannot identify the environment. The helper creates an owner-only, Git-ignored file named .dev.vars.sandbox and never replaces an existing file. If you previously configured .dev.vars, the runner accepts it only with owner-only permissions and an explicit DOKU_IS_PRODUCTION=false. Never use production credentials. Keep other development secrets separate.
- Before testing delivery, check the selected Non-SNAP VA under Settings → Payment Settings → Virtual Account → Configure in the Sandbox dashboard. DOKU requires a registered Payment Notification URL whose path matches the per-order override. For Kembar the path is `/webhook/doku`. The approved URL is `https://kembar-doku-sandbox.bryyzxm.workers.dev/webhook/doku`. Confirm its `/health` endpoint reports `production: false` before creating an order. Do not use the billing staging Worker host for the webhook ingress. Check delivery history under Settings → HTTP Notifications.
- Each Sandbox run creates one disposable Rp149,000 order in Sandbox and an in-memory local database. DOKU sends the signed event to the dedicated ingress Worker, which verifies the exact body and signature before keeping it briefly in its isolated KV namespace. The local runner reads the event with authenticated Wrangler access and verifies the signature again before applying it to the disposable database. The ingress stores events for at most 30 minutes. The site, login, admin and local inbox remain private. Preserve merchant restrictions.
- For BNI, follow **Settings → Simulator → Virtual Account (Non SNAP) → BNI → Register** in DOKU Sandbox. The runner opens the linked BNI eCollection beta Payment Simulator. The old standalone inquiry returned “Transaction Not Found” for a valid registered VA. Wait for the hosted VA, then enter `inquiry`. Enter `pay` once after the match. The runner checks the invoice, VA, IDR 149000 total, deadline and Credit direction before submitting Flag. It then waits for the signed webhook and browser return. A failed or interrupted run requires `--status` before another invoice. Never resubmit an uncertain payment. Other interactive methods require `--headed` after the minutes argument.
- For the paid case, use the hosted page to generate a Sandbox VA. Use only that VA and the matching official Sandbox simulator tab. Verify the amount before simulating payment. Return to the original checkout and wait for the Kembar callback. The runner requires the matching signed webhook, one sold slot, signed Check Status after a minute, a desktop API login on the same account, a 365-day term, a valid signed grant and one receipt. Email is simulated. No desktop installer or real mail service runs in this test.
- The expiry case closes the hosted page without choosing a channel. It starts checking 61 seconds after the provider deadline and repeats every minute for up to six checks while pending or processing. A selected VA expiring, a delayed notification, a method switch and a provider refund each need separate evidence before release. Never retry an uncertain payment until the Sandbox order has been checked.
- The runner closes its local listener and browser when it exits. Sandbox orders remain visible at the provider, and ingress KV entries expire after 30 minutes. Keep only sanitized results and the method name in test reports. Checkout URLs, keys, signing material, VA numbers, OTPs and raw provider responses stay out of logs.
- Start with VA BNI. Follow the waves in `PAYMENT_CHANNELS.md`. QRIS is production-only. Use offline rehearsal and keep release blocked until a separate verification plan is approved. BCA and BNI Sandbox notification settings currently point to the stable ingress. A saved URL does not count as proof of provider delivery. The runner must observe the signed event through the ingress and reconcile the matching invoice and amount before reporting a pass.

## Release configuration and private production waves

1. Record provider evidence in [the method matrix](PAYMENT_CHANNELS.md). Pin each method and duration in `DOKU_METHODS_15M` or `DOKU_LONG_METHODS` and put its verified contract in `DOKU_CONTRACTS`. The key is the exact Checkout code. Provide `active`, `kinds`, `minutes`, `min`, `max`, `fee`, the observed notification `channel` and a sanitized `sandbox` evidence ID for supported methods. For QRIS use the separate evidence below. Production also requires `personal: true`, `staging` and `review`. For cards or wallets, confirm the merchant fee including its percentage and tax before entering a per-order cost bound.
2. With every public switch closed, prepare a written financial cap. Include charge amount, gateway fee with tax, refund/journal fees, expected volume and maximum aggregate cost. Get approval before adding any live `test_waves` or `test_grants` row. Use dedicated, verified accounts and separate purchase and renewal grants. Set an expiry and count cap. The database atomically charges the approved cap for every attempt that reserves an invoice, including uncertain attempts. Unused or definitively failed attempts still count until the operator reconciles the wave. Treat retries as budgeted attempts.
3. Keep `SALES_PAUSED=true`, `DOKU_PRODUCTION_VERIFIED` empty and the public contract without release approval. Set `DOKU_PRIVATE_WAVE`, restrict the list to the approved method, and allow checkout only for the wave. `CHECKOUT_DISABLED=true` stops the private wave too. Testers authorize their own transfer, OTP, card or PayLater. The frontend can't choose a test price. Test orders use the real activation path but consume no public slots and appear separately in the admin cost and order views. After settlement and refund tests, close the wave and revoke the purchase entitlement using the admin action. A previously issued offline grant may remain usable until its signed expiry if the tester stays offline.
4. Compare settlement before filling `privatePayment` and `settlement` evidence IDs. Verify the refund path, desktop payment and signed installer, then record `refund` and `desktop`. Separate public approval becomes `releaseApproval`. Only then pin `CODE:minutes` in `DOKU_PRODUCTION_VERIFIED` and approve the public opening. Legacy licenses, outstanding webhooks and prior orders remain independent of this switch.

### QRIS while approval is pending

Keep QRIS out of both allowlists. Check **Settings → Account → Service → QRIS → See Details**. The status in the method matrix is a dated observation. The Worker does not query the merchant dashboard. The operator must verify the merchant and retain a private record. Remove the method immediately if approval is withdrawn. Keep reconciliation enabled for earlier invoices.

1. Run `node --test test/qris.test.js` and `node test/sandbox.mjs --rehearse QRIS 15` from billing. Only offline fixtures exercise QRIS. The runner rejects Sandbox purchase and expiry before reading credentials. Test staging infrastructure separately with a supported method such as VA BNI.
2. Only after final approval, record `activation` exactly as `Approved by PTEN`, `activationEvidence` as the sanitized reference for that merchant and `rehearsal` as the offline test reference in the QRIS contract. A Sandbox string cannot establish these facts. The separate `staging` reference covers environment isolation and the shared billing flow. All usual private and public approval requirements still apply.
3. For a separately authorized private test, confirm the actual minimum, merchant fee schedule, taxes, refund fee and spending cap first. DOKU's [QRIS guide](https://docs.doku.com/get-started/manage-business/manage-payment-methods/qris) lists Rp1,000 processing before tax up to Rp100,000 and 0.7% MDR above it for eligible new merchants approved from 1 November 2026. Confirm eligibility and contract before budgeting. At Rp149,000 the illustrative MDR is Rp1,043. This is not a test authorization.
4. Verify hosted deadline, actual QR expiry, payment, signed notification, matching status, one receipt and one 365-day grant. Reconcile settlement and refund before any public approval.

### Wave 1 draft, VA BNI

| Item | Status |
|---|---|
| Planned attempts | One paid purchase and one refund on the same order. Quote renewal separately if the purchase does not cover the required renewal evidence. |
| Charge amount | DOKU lists Rp1 as the general VA BNI minimum. Confirm the effective merchant and bank minimum before locking the test price. |
| Gateway fee | DOKU public price shows Rp4.000 per VA transaction before tax. Confirm the merchant contract, applicable tax and settlement withholding. |
| Refund and support fees | Pending DOKU confirmation. Neither return of the original gateway fee nor zero refund fees can be assumed. |
| Spending cap and approval | **Pending.** Cap equals the approved charge plus gross gateway and refund costs, multiplied by the maximum approved attempts. No grant or charge authorized yet. |

Repeat the cost sheet for each wave. Use the admin waves view for reserved spend and order count. Compare it with the settlement export for actual charges and fees. Record deviations in the settlement review queue before another wave.

## Refund procedure

- Ask for the order number through Kembar support. Verify the buyer using the account, and confirm the amount, channel, transaction reference and charged status in DOKU. Document the reason and operator decision. Never request a card number or OTP. Keep compensation and consumer-rights decisions separate from a provider status.
- Card, KKI and Google Pay when compatible. Use the full or partial refund procedure for the actual card transaction in DOKU. Confirm who can approve and verify the final status and settlement. Keep partial refunds and disputes in review. This workflow needs real evidence for each distinct path before release.
- VA, QRIS, wallets, minimarket and PayLater. Confirm refund eligibility and fees with DOKU Support per method. Compare the DOKU reference and refunded amount with the order. If this path does not emit a signed final refund, use the audited `confirm-refund` admin action after obtaining a final, matching, full refund confirmation. This action records a completed refund. It does not send money.
- Full refunds revoke the corresponding access. For renewals the entitlement term is recalculated using only the remaining paid extensions and the original term. Leave previous paid time intact. Confirm the account, receipt and financial record. Treat any gap between the monetary result and entitlement as a release blocker.

## Monitoring and recovery

Keep the admin alerts view and DOKU delivery and settlement histories open during the first 72 hours of each public method. Count at least ten successful public orders per method before marking it stable. Use observation status for lower-volume methods. Check hourly during initial staffed rollout and daily after the observation window. Alert delivery outside the admin queue still requires an approved destination and a staging drill.

| Signal | Response |
|---|---|
| Paid order lacks access after five minutes | Review the admin alert and restart reconciliation for that order. Verify its grant before resuming expansion. |
| Duplicate payment or sold/reserved above capacity | Pause the method and investigate the financial and entitlement states. Do not release holds on a browser timeout. |
| Three consecutive technical provider errors | Method pauses for new checkout. Confirm a healthy provider response and review all in-flight orders before resuming. |
| Deadline passed 15 minutes with no final status | The order enters the review queue. Retain its reservation while it may still be paid. Cron retries at increasing intervals up to five attempts. |
| Settlement mismatch, partial refund or dispute | Open the review queue and hold rollout expansion until the provider's final record agrees. |

Use the per-method pause first. Use the two global checkout switches for an incident across methods. Keep webhooks and Cron live. If reverting to a prior Worker that lacks the newer routes or guard, require a closed checkout and confirm legacy order processing before routing traffic. Restore D1 backups to an isolated target and compare counts, referential integrity and access before changing the binding. Do not restore an old snapshot over a database that accepted later payments.

### QRIS and e-wallet Sandbox runs

Use the billing directory. Run `node test/wallet-browser.mjs` and `node test/sandbox.mjs --rehearse EMONEY_DANA 15` for offline checks. Substitute any exact Checkout code in PAYMENT_CHANNELS.md. Add `--desktop` for 1440px. The default viewport is 390px. Rehearsal checks the fake success query, closes the payment tab, delivers a signed fixture twice and checks the authenticated status in a new tab.

Check Sandbox Checkout Orders and the private checkpoint before **each** new attempt. Verify the Sandbox notification URL for that channel and the health check described above. Choose **one** invocation after confirming the previous order is final. Do not batch these commands.

| Method | Arguments after `DOKU_SANDBOX_PREVIOUS_FINAL=yes node test/sandbox.mjs` |
|---|---|
| QRIS | Offline only. Run `node test/sandbox.mjs --rehearse QRIS 15` without the Sandbox prefix. DOKU has no QRIS simulator. |
| DOKU Wallet | `--sandbox EMONEY_DOKU 15 --headed` with the dashboard's Non SNAP tester |
| DANA | `--sandbox EMONEY_DANA 15 --simulate` using the hosted test-account controls |
| OVO | `--sandbox EMONEY_OVO 15 --simulate` using an Active tester and OVO Cash |
| ShopeePay | `--sandbox EMONEY_SHOPEE_PAY 15 --headed` with the official Jump App simulator |
| LinkAja | `--sandbox EMONEY_LINKAJA 15 --headed` with the current Sandbox redirect |

For manual testing use `--headed` instead of `--simulate`. Never supply a real wallet, real QR scan, a personal number or a real payment credential. Stop if the Sandbox origin, method or bill does not match. For OVO, allow for a shorter on-screen approval countdown. For LinkAja, request a Sandbox tester if one is not provided and use only a token generated for this order. A failed attempt may still leave the order payable. Never reuse the example token in the LinkAja guide.

After closing a browser or an interrupted payment, run `node test/sandbox.mjs --recover` first if payment may have succeeded. This replays the original signed SUCCESS from the 30-minute KV buffer twice in a fresh local account, requires a matching signed Check Status and exercises desktop activation. It does not verify the original browser redirect. If there is no event, `node test/sandbox.mjs --status` checks the outstanding invoice only, after at least one minute. Expired or refunded closes the checkpoint. Paid retains it for a late webhook. Use `--status --accept-status-only` only when deliberately recording an incomplete proof without webhook delivery. Pending, failed attempts and ambiguous responses must remain blocked. For an interrupted, unpaid attempt, use `node test/sandbox.mjs --status --wait-expiry` for the same bounded expiry checks. Pending or processing returns exit code 2 and keeps the checkpoint. Never clear the checkpoint just because time elapsed. Keep production checkout paused.

## Kembar ID • 28 Desember 2026

Konfigurasi staging tertutup, migration 0011, batas akses, bukti lokal dan langkah rollback ada di [KEMBAR-ID-STAGING.md](KEMBAR-ID-STAGING.md). Gunakan konfigurasi staging eksplisit dan pertahankan allowlist kosong sampai owner membuka pengujian.
