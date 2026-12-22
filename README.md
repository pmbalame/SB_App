# SB App — salon booking SaaS (Firebase)

Multi-salon booking and management platform. Each **salon (tenant)** has its own logo, colors, prices,
promotions, gift cards, loyalty rewards, post-service assessment, team and domain.
The first salon is **Lina Romana Estética**.

- **Web app** (also installable as a PWA) on Firebase Hosting
- **Android app** (Capacitor) for clients and staff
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

## Features per salon (admin)

- **Branding**: logo upload (resized in the browser, stored on the salon), primary/accent/background colors, tagline. Applied live to every device.
- **Services & prices**, **professionals**, opening hours, closed days, time zone, currency, accepted payment methods.
- **Promotions (sales)**: % or fixed discount, per service, date range, weekdays, optional promo code. The best promotion is applied automatically and shown to clients.
- **Gifts**: gift cards ("vales-oferta") with a code and balance — pay a service with *Vale-oferta* (balance refunded if the completion is undone); loyalty **rewards** clients exchange for points.
- **Assessment after the service**: configurable questionnaire (stars or text) + overall rating and comment; results and comments in Reports.
- **Domain**: salon link `https://<site>/s/<salon-code>`, optional `<code>.<base-domain>` subdomain, own domain request (activated by the platform admin).
- **Reports**: revenue by day/service/professional/payment, discounts, promotions used, app vs walk-in bookings, assessment averages, CSV export.

## Project layout

```
functions/            API (Cloud Function "api")
  src/app.js          Express app and route mounting
  src/tenant.js       salon defaults, loading, X-Tenant middleware
  src/auth.js         roles, custom tokens, ID-token verification
  src/provision.js    create salons/users (logins are unique per salon)
  src/pricing.js      promotions and price quotes
  src/realtime.js     "pulse" documents for live refresh
  src/routes/*.js     public, auth, catalog, appointments, marketing, management, platform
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
platform/config                       app name, base domain, public URL, self-signup, defaults
platform_admins/{id}                  super admins (email + bcrypt hash)
domains/{host}                        custom domain -> tenant_id
tenants/{tid}                         settings, branding, assessment, plan, status, custom_domain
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
cd web && VITE_USE_EMULATORS=true npm run build && cd .. && firebase emulators:start --project demo-sbapp
```

In another terminal, create the demo salon and data:

```bash
cd functions && FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 GCLOUD_PROJECT=demo-sbapp node scripts/bootstrap.js --demo
```

Open http://127.0.0.1:5000/s/lina-romana

| Account | Login | Password |
|---|---|---|
| Salon admin | `840000000` | `admin123` |
| Counter (walk-ins) | `balcao` | `balcao123` |
| Demo client | `841000000` | `cliente123` |
| Platform (http://127.0.0.1:5000/plataforma) | `admin@sbapp.local` | `superadmin123` |

For hot reload use `cd web && VITE_USE_EMULATORS=true npm run dev` (http://localhost:5173) while the emulators run.

## Deploy to Firebase

Branches: **`staging`** → staging project (testing), **`master`** → production. Merge to `master` through pull requests.

### 1. Create the Firebase projects (once)

For each environment (e.g. `sb-app-staging` and `sb-app-prod`) in https://console.firebase.google.com:

1. **Create project** and switch to the **Blaze** (pay-as-you-go) plan — required for Cloud Functions. Small salons normally stay inside the free quota; set a budget alert.
2. **Build → Firestore Database → Create database** (production mode). Location: `africa-south1` (Johannesburg) or `eur3`.
3. **Build → Authentication → Get started** (no sign-in provider needs to be enabled; the app uses custom tokens).
4. **Project settings → Your apps → Add app → Web** (any name). The APK pipeline reads this config.
5. Allow the API to sign login tokens — in Google Cloud Shell (top-right of console.cloud.google.com):

   ```bash
   gcloud services enable iamcredentials.googleapis.com --project PROJECT_ID
   ```

   ```bash
   SA=$(gcloud projects describe PROJECT_ID --format='value(projectNumber)')-compute@developer.gserviceaccount.com && gcloud iam service-accounts add-iam-policy-binding $SA --member="serviceAccount:$SA" --role=roles/iam.serviceAccountTokenCreator --project PROJECT_ID
   ```

6. **Service account for GitHub**: console.cloud.google.com → IAM → Service accounts → Create, with roles
   *Firebase Admin*, *Cloud Functions Admin*, *Cloud Run Admin*, *Service Account User*, *Artifact Registry Administrator*,
   *Cloud Build Editor*, *Firebase Hosting Admin*, *API Keys Viewer*. Then **Keys → Add key → JSON** and download it.

### 2. Configure GitHub (once)

Repository → **Settings → Secrets and variables → Actions**:

| Type | Name | Value |
|---|---|---|
| Variable | `FIREBASE_PROJECT_STAGING` | staging project id |
| Variable | `FIREBASE_PROJECT_PROD` | production project id |
| Variable | `SEED_DEMO` | `true` to fill staging with demo data (optional) |
| Variable | `APP_TENANT` | salon opened by the APK (default `lina-romana`) |
| Secret | `FIREBASE_SERVICE_ACCOUNT_STAGING` | content of the staging JSON key |
| Secret | `FIREBASE_SERVICE_ACCOUNT_PROD` | content of the production JSON key |
| Secret | `SUPERADMIN_EMAIL` / `SUPERADMIN_PASSWORD` | first platform admin |
| Secret | `ADMIN_PHONE` / `ADMIN_PASSWORD` | first Lina Romana admin |
| Secret | `COUNTER_PASSWORD` | password of the `balcao` account |

### 3. Deploy

Push to `staging` (or run **Actions → Deploy → Run workflow**). The workflow builds, deploys Hosting + the `api` function +
Firestore rules, then creates the first accounts (only if missing). The site is at `https://<project-id>.web.app`.

Manual deploy from a computer: `firebase login`, then `cd web && npm run build && cd .. && firebase deploy --project staging`.

### Region

The function runs in `europe-west1`. To change it, edit `functions/index.js` **and** the rewrite in `firebase.json`.

### Custom domains

1. Platform admin sets the **base domain** in `/plataforma → Configuração` (optional) and maps salon domains in **Domínios**.
2. Add the same domain in **Firebase Console → Hosting → Add custom domain**, create the DNS records it shows; HTTPS is automatic.
3. Visitors on that domain open the right salon automatically. Without a domain, salons use `https://<site>/s/<salon-code>`.

## Android test version (APK)

After every successful staging deploy, **Actions → Android APK** builds a debug APK connected to the staging project and
publishes it on the release page **"Teste Android (staging)"** (`https://github.com/<owner>/<repo>/releases/tag/apk-staging`).
Send that link to testers: on an Android phone they open it, tap the `.apk` and allow "install unknown apps".
It can also be built by hand: **Actions → Android APK → Run workflow** (choose staging or production).

Local build (Android Studio / SDK installed): fill `web/.env.production.local` (see `web/.env.example`), then
`cd web && npm run android:apk` → `web/android/app/build/outputs/apk/debug/app-debug.apk`.

For Google Play, build a signed App Bundle in Android Studio (*Build → Generate Signed App Bundle*).

## Notes for developers

- Every API call sends `X-Tenant: <salon-code>` and `Authorization: Bearer <Firebase ID token>`. The server re-reads the
  user document on each call, so deactivations and role changes apply immediately.
- Custom claims: `tid`, `role`, `member_id` (`user_id` is reserved by Firebase).
- Times are stored as salon-local strings `YYYY-MM-DDTHH:MM`; "now" is computed with the salon's `timezone`.
- Queries filter on one field and the rest in memory, so no composite indexes are needed. Client search loads the salon's
  clients (fine for a few thousand per salon); move to a search service if a salon grows much larger.
- Logos are data URLs (≤ ~300 KB) on the salon document; move to Cloud Storage if you need bigger images.
