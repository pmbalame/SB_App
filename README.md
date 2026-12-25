# Stay+ Salon — salon booking SaaS (Firebase), powered by PM - Digital Solutions

Multi-salon booking and management platform sold to beauty salons on three plans. Every salon starts with the
**system logo and theme** and, depending on its plan, customizes its logo, colors, prices, promotions, gift cards,
loyalty rewards, post-service assessment, team and domain.

- **Web app** (also installable as a PWA) on Firebase Hosting
- **Android and iOS apps** (Capacitor) for clients and staff
- **Notifications**: alerts inbox (🔔) in every app + push messages (Firebase Cloud Messaging) on Android, iOS and the web
- **API**: one Cloud Function (`api`, Express) + **Firestore** + **Firebase Auth**
- **Real time**: Firestore listeners on small "pulse" documents (no socket server)

## Roles

| Role | Who | Can do |
|---|---|---|
| `superadmin` | SaaS owner (`/plataforma`) | Create/suspend salons, plans, platform domain settings, map custom domains, support access to any salon |
| `admin` | Salon owner | Everything in the salon: reports, services & prices, promotions, gift cards & rewards, logo & colors, assessment questions, team, settings, domain request |
| `manager` | Receptionist / manager | Dashboard, agenda (confirm, start, complete, payments, reschedule), clients, gift cards. **Cannot create bookings.** |
| `counter` | Shared walk-in account, login **`balcao`** | Books clients who come to the salon or call (people who don't use apps): find client by phone or create one, then the same 4 booking steps. Large buttons. |
| `client` | Salon clients | Book, cancel, history, assessment after the service, promotions, gift cards, points/rewards |

Only **clients** (for themselves) and the **counter** create bookings. Bookings from the counter are confirmed
immediately; app bookings are "pending" unless the salon turns on *auto-confirm*.

## Plans and billing

| Plan | Default price | Includes |
|---|---|---|
| **Grátis** | free, **with ads** | app + walk-in bookings, agenda, clients; 1 professional, 1 staff login |
| **Básico** | symbolic **USD 0.99 / week · 2.99 / month · 25 / year** | no ads, own logo, points, totals report; up to 2 / 2 |
| **Profissional** | **USD 29 / week · 109 / month · 1 200 / year** | + own colors and font, promotions, gift cards and rewards, custom assessment, full reports, **API and integrations**; up to 10 / 10 |
| **Pré-pago** | pay per booking: **100 for USD 10 · 500 for 40 · 2 000 for 120** | Profissional features; each new booking uses 1 credit |
| **Premium** | **USD 15 000 implementation** | everything: own domain, salon-branded Android/iOS app, unlimited, priority support |
| *Experiência* (trial) | free, `trial_days` (30) | Profissional features, then falls back to Grátis |

All prices, periods, credit packs, features and limits are editable in **/plataforma → Planos**
(`platform/config.plans`; a price of 0 hides that period).

**Subscriptions (weekly / monthly / yearly).** In **Plano e faturação** the salon picks a plan and a period
(the switch shows the saving, e.g. "Poupe 51%") → an invoice is issued at once → the platform admin records
the payment in **/plataforma → Faturação** (M-Pesa, e-Mola, transfer…) → the plan is active and `paid_until`
moves 7 days, 1 month or 1 year. Renewal alerts: weekly 2 days before, monthly 7 and 2, yearly 30 and 7.

**Prepaid ("pagamento a cada esgotamento").** The salon buys a credit pack; each booking (app or counter) uses
1 credit. At `credit_low` (20) the admins are alerted; with **automatic top-up** on, the invoice for the chosen
pack is issued by itself (never two open at once). At 0 the salon can still book `credit_grace` (10) more, then
bookings stop with HTTP 402 until the payment is recorded and the credits are added. The platform can also
add or remove credits by hand (± in **Salões**).

**Ads.** Plans without the feature "Sem anúncios" (the Grátis plan) show campaigns created in
**/plataforma → Anúncios**: title, text, image, link, period, where it appears (client home, staff dashboard,
login screen), optionally only some plans or salons. Views and clicks are counted per day and per salon
(`ads/{id}`) so advertisers can be billed.

Billing status per salon: *trial*, *active*, *unpaid*, *overdue*, *exhausted* (prepaid, no credits). Features are
enforced by the API (`requireFeature` → HTTP 402) and shown with a 🔒 in the app.

## Integrations (API, Power BI, DHIS2, Primavera, webhooks)

Plan feature **api** (Profissional, Pré-pago, Premium). The salon admin manages everything in **Gestão → Integrações**.

- **API keys:** `sp_live_…`, read-only, one per system; only a SHA-256 hash is stored (`api_keys/{hash}`), so a
  key is shown once. Send it as `X-Api-Key` (or `Authorization: Bearer`, or `?key=` for tools without headers).
- **Data API** `https://<host>/api/v1/…`: `appointments`, `sales`, `daily`, `clients`, `services`, `professionals`.
  Add `?from=YYYY-MM-DD&to=YYYY-MM-DD` (max 366 days) and `?format=csv` (`;`-separated, UTF-8 with BOM). JSON is `{ count, data }`.
- **Power BI / Excel:** the page generates the Power Query (M) code with the key; credentials "Anonymous";
  scheduled refresh in the Power BI Service works.
- **DHIS2** (e.g. SISMA): map indicators (bookings, done, cancelled, no-shows, walk-ins, app bookings, unique clients,
  new clients, revenue, average rating) to data element UIDs (`dataElement[.categoryOptionCombo]`), set the orgUnit
  (and dataSet). Preview, send a month now, or turn on automatic sending of the previous month (the `jobs` function,
  from the 1st of each month; failures alert the admins). Sent to `/api/dataValueSets` with basic auth; the password is
  kept in `tenants/{tid}/secrets/dhis2` and never returned. DHIS2 tools can also pull `GET /v1/dhis2/datavalues?period=AAAAMM`.
- **Primavera:** completed services as sales document lines (TipoDoc, Série, Entidade, Artigo, Quantidade, Preço,
  Desconto, IVA, Total, Modo de pagamento…) for the document import, as a CSV download or `GET /v1/primavera/sales`.
  Document type, series, VAT rate (16 %), prices with/without VAT, client code and the article code of each service are set
  on the page. For automatic posting into Primavera, an integrator reads that endpoint or receives the webhooks.
- **Webhooks:** `appointment.created|updated|completed|cancelled`, `client.created`, POSTed as JSON with
  `X-StayPlus-Signature: sha256=<HMAC-SHA256 of the body with the webhook secret>`; last deliveries are listed.
- **Platform (Stay+) Power BI:** keys created in **/plataforma → API** read every salon:
  `/v1/platform/salons`, `/v1/platform/invoices`, `/v1/platform/usage`.

## System theme

The bundled logo (`web/public/logo.svg`, Android icons and splash) and the violet/pink dark theme are the default
for everyone. The platform admin can change the default logo, colors and font in **/plataforma → Tema do sistema**.
A salon's own branding is stored as overrides on top of it; **Tema do sistema** in the salon's *Logótipo e cores*
page removes them.

**Customer logo placeholder:** until a salon uploads its logo, the app shows a badge with the salon's initials in its
theme colors (`placeholderLogo()` in `web/src/tenant.jsx`), and the *Logótipo e cores* page shows an empty
"O seu logótipo aqui" upload box. The lotus is the Stay+ product mark (app icon, salon picker), not a salon logo.
To use an official Stay+ logo, replace `web/public/logo.svg` and the PNG icons in `web/public` and
`web/android/app/src/main/res/mipmap-*` / `drawable*/splash.png`.

## Features per salon (admin)

- **Branding**: logo upload (resized in the browser, stored on the salon), primary/accent/background colors with ready-made presets, heading font, tagline. Applied live to every device.
- **Services & prices**, **professionals**, opening hours, closed days, time zone, currency, accepted payment methods.
- **Promotions (sales)**: % or fixed discount, per service, date range, weekdays, optional promo code. The best promotion is applied automatically and shown to clients.
- **Gifts**: gift cards ("vales-oferta") with a code and balance — pay a service with *Vale-oferta* (balance refunded if the completion is undone); loyalty **rewards** clients exchange for points.
- **Assessment after the service**: configurable questionnaire (stars or text) + overall rating and comment; results and comments in Reports.
- **Domain**: salon link `https://<site>/s/<salon-code>`, optional `<code>.<base-domain>` subdomain, own domain request (activated by the platform admin).
- **Reports**: revenue by day/service/professional/payment, discounts, promotions used, app vs walk-in bookings, assessment averages, CSV export.

## Notifications and alerts

Every alert goes to the user's **inbox** (🔔 in the app, with unread counter) and, when the user allowed notifications
on a device, as a **push message** to that device even if the app is closed. Tapping it opens the right screen.

| Event | Who is told |
|---|---|
| Client books in the app | salon admin + managers ("Novo pedido de marcação") |
| Counter books a walk-in | the client, if they have the app |
| Booking confirmed / rescheduled / cancelled by the salon | the client |
| Client cancels | admin + managers |
| Service completed | the client: "Como correu?" → opens the assessment |
| Client rates a service | admin (low ratings flagged ⚠) |
| Reminder 24 h / 2 h / 1 h before (salon setting) | the client (scheduled job, every 15 min) |
| Promotion announced (📣 in Promoções, once a day) | all clients (inbox + push) |
| Gift card issued to a client's phone, reward redeemed | the client |
| Invoice issued, payment received, trial ending (7/1 days), renewal (30/7 days), payment overdue (weekly) | salon admin |

Clients choose in *Perfil → Notificações*: reminders, promotions, push on/off.
Code: `functions/src/notify.js` (inbox + FCM), `functions/src/alerts.js` (texts), `functions/src/jobs.js`
(reminders, billing alerts; Cloud Function `jobs`), `web/src/push.js`, `web/src/components/Bell.jsx`, `web/public/sw.js`.
On the emulator and in tests, push messages are not sent (only the inbox); see `notify.sent`.

## Project layout

```
functions/            API (Cloud Function "api")
  src/app.js          Express app and route mounting
  src/tenant.js       salon defaults, system theme, plans & features, X-Tenant middleware
  src/auth.js         roles, custom tokens, ID-token verification
  src/provision.js    create salons/users (logins are unique per salon)
  src/pricing.js      promotions and price quotes
  src/realtime.js     "pulse" documents for live refresh
  src/billing.js      invoices, payments, subscription periods, prepaid credits and auto top-up
  src/integrations.js API keys, data sets/CSV, DHIS2, Primavera, webhooks
  src/notify.js, alerts.js, jobs.js  notifications, alert texts, scheduled reminders/billing/DHIS2
  src/routes/*.js     public, auth, catalog, appointments, marketing, notifications, ads, integrations, api_v1, management, platform
  scripts/bootstrap.js  first super admin + platform config + first salon (idempotent)
  scripts/demo.js       demo data (staging / emulator only)
  test/api.test.js      end-to-end API tests on the emulators
web/                  React app + Android project (web/android)
  src/tenant.jsx      which salon, branding
  src/auth.jsx        session (Firebase Auth custom token)
  src/realtime.js     Firestore listeners
  src/pages/          client/, counter/, admin/, platform/
firebase.json         Hosting (+ /api rewrite), Functions, Firestore, emulators
firestore.rules       clients can only read their "pulse" docs; everything else goes through the API
.github/workflows/    ci.yml (tests), deploy.yml (Firebase), android.yml (test APK)
```

### Data model (Firestore)

```
platform/config                       app name, base domain, public URL, self-signup, defaults, system branding, plans
invoices/{id}                         number, tenant, plan, kind (setup|weekly|monthly|annual|credits), credits, amount, status (open|paid|cancelled), auto
ads/{id}                              campaign, placements, period, views/clicks (+ by_day, by_tenant)
api_keys/{sha256}                     tenant_id | platform scope, name, prefix, last_used_at, revoked
platform_admins/{id}                  super admins (email + bcrypt hash)
domains/{host}                        custom domain -> tenant_id
tenants/{tid}                         settings, branding overrides, assessment, plan, billing_period, trial_ends, paid_until, setup_paid, credits {balance, auto_topup}, integrations, upgrade_request, status, custom_domain
tenants/{tid}/secrets/{dhis2|webhooks}  integration secrets (never sent to the apps)
tenants/{tid}/webhook_log/{id}        webhook deliveries
tenants/{tid}/users/{id}              admin | manager | counter | client (+ points, visits, total_spent)
tenants/{tid}/logins/{phone}          unique login -> user id
tenants/{tid}/services|professionals|promotions|rewards|reward_redemptions
tenants/{tid}/appointments/{id}       denormalized names, date, start_at/end_at (salon local time), price, discount, channel
tenants/{tid}/gift_cards/{CODE}       value, balance, status, redemptions
tenants/{tid}/day_locks/{date}        serializes bookings of one day (no double booking)
tenants/{tid}/pulse/{staff|public|u_<id>}  real-time signals
```

## Local development (emulators)

Needs **Node.js 22** and **Java 25+** (Firestore emulator).

```bash
npm i -g firebase-tools
```

```bash
cd functions && npm ci && cd ../web && npm ci
```

Run the tests (starts Firestore + Auth emulators):

```bash
cd functions && npm test
```

Run the whole stack:

```bash
cd web && VITE_USE_EMULATORS=true npm run build && cd .. && firebase emulators:start --project demo-stayplus
```

In another terminal, create the demo salon and data:

```bash
cd functions && FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 GCLOUD_PROJECT=demo-stayplus node scripts/bootstrap.js --demo
```

Open http://127.0.0.1:5000/s/demo (the demo salon, on the Profissional plan)

| Account | Login | Password |
|---|---|---|
| Salon admin | `840000000` | `admin123` |
| Counter (walk-ins) | `balcao` | `balcao123` |
| Demo client | `841000000` | `cliente123` |
| Platform (http://127.0.0.1:5000/plataforma) | `admin@stayplus.local` | `superadmin123` |

For hot reload use `cd web && VITE_USE_EMULATORS=true npm run dev` (http://localhost:5173) while the emulators run.

## Deploy to Firebase

Branches: **`staging`** → staging project (testing), **`master`** → production. Merge to `master` through pull requests.

### 1. Create the Firebase projects (once)

For each environment (e.g. `stayplus-salon-staging` and `stayplus-salon-prod`) in https://console.firebase.google.com:

1. **Create project** and switch to the **Blaze** (pay-as-you-go) plan — required for Cloud Functions. Small salons normally stay inside the free quota; set a budget alert.
2. **Build → Firestore Database → Create database** (production mode). Location: `africa-south1` (Johannesburg) or `eur3`.
3. **Build → Authentication → Get started** (no sign-in provider needs to be enabled; the app uses custom tokens).
4. **Project settings → Your apps → Add app → Web** (any name). The APK pipeline reads this config.
5. **Cloud Messaging (push)**: Project settings → Cloud Messaging →
   - *Web Push certificates* → **Generate key pair**; copy the key into the GitHub variable `FIREBASE_VAPID_KEY_STAGING` / `_PROD`.
   - *Apple app configuration* (for iOS push) → upload an **APNs Authentication Key** (.p8) created at
     developer.apple.com → Certificates, IDs & Profiles → Keys (enable "Apple Push Notifications service"), with your Team ID and Key ID.
   The Android and iOS apps are registered in the project automatically by the build workflows (`scripts/firebase-app-config.js`).
6. Allow the API to sign login tokens — in Google Cloud Shell (top-right of console.cloud.google.com):

   ```bash
   gcloud services enable iamcredentials.googleapis.com --project PROJECT_ID
   ```

   ```bash
   SA=$(gcloud projects describe PROJECT_ID --format='value(projectNumber)')-compute@developer.gserviceaccount.com && gcloud iam service-accounts add-iam-policy-binding $SA --member="serviceAccount:$SA" --role=roles/iam.serviceAccountTokenCreator --project PROJECT_ID
   ```

7. **Service account for GitHub**: console.cloud.google.com → IAM → Service accounts → Create, with roles
   *Firebase Admin*, *Cloud Functions Admin*, *Cloud Run Admin*, *Service Account User*, *Artifact Registry Administrator*,
   *Cloud Build Editor*, *Firebase Hosting Admin*, *API Keys Viewer*, *Cloud Scheduler Admin* (for the reminders job). Then **Keys → Add key → JSON** and download it.

### 2. Configure GitHub (once)

Repository → **Settings → Secrets and variables → Actions**:

| Type | Name | Value |
|---|---|---|
| Variable | `FIREBASE_PROJECT_STAGING` | staging project id |
| Variable | `FIREBASE_PROJECT_PROD` | production project id |
| Variable | `SEED_DEMO` | `true` to fill staging with demo data (optional) |
| Variable | `FIREBASE_VAPID_KEY_STAGING` / `FIREBASE_VAPID_KEY_PROD` | web push key (step 5) |
| Secret | `APPLE_TEAM_ID`, `ASC_KEY_ID`, `ASC_ISSUER_ID`, `ASC_KEY_P8` | optional: iOS TestFlight upload (see below) |
| Variable | `APP_TENANT` | optional: build the APK for one salon only (otherwise testers type the salon code) |
| Secret | `FIREBASE_SERVICE_ACCOUNT_STAGING` | content of the staging JSON key |
| Secret | `FIREBASE_SERVICE_ACCOUNT_PROD` | content of the production JSON key |
| Secret | `SUPERADMIN_EMAIL` / `SUPERADMIN_PASSWORD` | first platform admin |
| Secret | `ADMIN_PHONE` / `ADMIN_PASSWORD` | admin of the demo salon (staging, with `SEED_DEMO`) |
| Secret | `COUNTER_PASSWORD` | password of the `balcao` account |

### 3. Deploy

Push to `staging` (or run **Actions → Deploy → Run workflow**). The workflow builds, deploys Hosting + the `api` function +
Firestore rules, then creates the platform admin (and, with `SEED_DEMO=true`, the demo salon) if missing.
The site is at `https://<project-id>.web.app`; create customer salons in `https://<project-id>.web.app/plataforma`.

Manual deploy from a computer: `firebase login`, then `cd web && npm run build && cd .. && firebase deploy --project staging`.

### Region

The function runs in `europe-west1`. To change it, edit `functions/index.js` **and** the rewrite in `firebase.json`.

### Custom domains

1. Platform admin sets the **base domain** in `/plataforma → Configuração` (optional) and maps salon domains in **Domínios**.
2. Add the same domain in **Firebase Console → Hosting → Add custom domain**, create the DNS records it shows; HTTPS is automatic.
3. Visitors on that domain open the right salon automatically. Without a domain, salons use `https://<site>/s/<salon-code>`.

## Android test version (APK)

The app is called **Stay+ Salon** (package `com.stayplus.salon`); the screens show "Powered by PM - Digital Solutions" (company name and link editable in **/plataforma → Configuração**). On first open the user types the salon code (e.g. `demo`);
the app then shows that salon's logo and colors. After every successful staging deploy, **Actions → Android APK** builds a debug APK connected to the staging project and
publishes it on the release page **"Teste Android (staging)"** (`https://github.com/<owner>/<repo>/releases/tag/apk-staging`).
Send that link to testers: on an Android phone they open it, tap the `.apk` and allow "install unknown apps".
It can also be built by hand: **Actions → Android APK → Run workflow** (choose staging or production).

Local build (Android Studio / SDK installed): fill `web/.env.production.local` (see `web/.env.example`), then
`cd web && npm run android:apk` → `web/android/app/build/outputs/apk/debug/app-debug.apk`.

## Offline demo APK (no server)

For quick device tests before a Firebase project exists. The **Android demo APK** workflow builds
"Stay+ Salon Demo" (`com.stayplus.salon.demo`, installs next to the real app) and publishes it at
**Releases → Demo Android (offline)** on every push to `staging` (or Actions → Android demo APK → Run workflow).

How it works: `npm run build:demo` bundles the real API (`functions/src`) with small stand-ins
(`web/demo/shims`: an in-memory Firestore saved in the phone's storage, a mini Express router, Auth tokens,
crypto) into `src/demo/backend.gen.js`; the app's `/api` calls are answered inside the app. The first start
creates the "Stay+ Salon" demo salon with sample data. Test accounts are listed on the login screen:
admin `840000000`/`admin123`, counter `balcao`/`balcao123`, client `841000000`/`cliente123`,
platform `admin@stayplus.local`/`superadmin123`. "Repor dados" restores the sample data.
Limits: data stays on that phone (no sharing between testers), no push messages (the 🔔 inbox works),
webhooks/DHIS2 sending need the real server.

## iOS app

The iOS project is in `web/ios` (Capacitor 9, Swift Package Manager, bundle id `com.stayplus.salon`, iOS 16+).
**Actions → iOS app** runs on a macOS runner after each staging deploy (or by hand):

- always builds a **Simulator** version (artifact `ios-simulator-…`; unzip and drag `App.app` onto an Xcode Simulator);
- with the Apple secrets, archives, signs (automatic signing with the App Store Connect API key) and **uploads to TestFlight**.
  Testers install the *TestFlight* app on their iPhone and accept the invitation from App Store Connect → TestFlight.

One-time Apple setup: Apple Developer Program (99 USD/year); in App Store Connect create the app with bundle id
`com.stayplus.salon`; create an API key (Users and Access → Integrations → App Store Connect API, role *App Manager*)
and save `ASC_KEY_ID`, `ASC_ISSUER_ID`, the .p8 content as `ASC_KEY_P8` and your `APPLE_TEAM_ID` as GitHub secrets;
upload the APNs key to Firebase (Deploy step 5). Local build on a Mac: put `GoogleService-Info.plist` in
`web/ios/App/App/` (`node scripts/firebase-app-config.js <project> ios web/ios/App/App/GoogleService-Info.plist`),
then `cd web && npm run build && npx cap sync ios && npx cap open ios`.

The Capacitor CLI (`npx cap …`) needs **Node.js 24**.

For Google Play, build a signed App Bundle in Android Studio (*Build → Generate Signed App Bundle*).

## Notes for developers

- Every API call sends `X-Tenant: <salon-code>` and `Authorization: Bearer <Firebase ID token>`. The server re-reads the
  user document on each call, so deactivations and role changes apply immediately.
- Custom claims: `tid`, `role`, `member_id` (`user_id` is reserved by Firebase).
- Times are stored as salon-local strings `YYYY-MM-DDTHH:MM`; "now" is computed with the salon's `timezone`.
- Queries filter on one field and the rest in memory, so no composite indexes are needed. Client search loads the salon's
  clients (fine for a few thousand per salon); move to a search service if a salon grows much larger.
- Logos are data URLs (≤ ~300 KB) on the salon document; move to Cloud Storage if you need bigger images.
