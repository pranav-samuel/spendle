# Spendle development guide

A receipt-tracking MVP for iOS and Android. Sign in, choose a receipt photo, review extracted details, and save it. The dashboard shows your five newest receipts and totals across all of your receipts; tap a receipt to see its items.

**Setup required:** apply the SQL migration, configure Supabase and Google Cloud, and set the mobile app's API URL. Local code changes do not deploy the backend or modify your hosted database.

## Stack and scope

- Expo SDK 58 / React Native frontend
- Supabase email/password authentication and Postgres storage
- FastAPI backend, Google Document AI OCR, and Gemini through Vertex AI
- USD receipts only; JPEG, PNG, and WebP uploads up to 10 MB
- Photo-library selection, editable receipt details and line-item names/quantities/prices
- Optional tax capture; totals include the actual printed grand total, not a recomputed sum

Camera capture, receipt deletion, editing saved receipts, pagination, push notifications, and a feedback service are not implemented. The app is focused on the scan → review → save flow.

## 1. Supabase

Create a Supabase project or use your existing one. In its SQL editor, run [`supabase/migrations/202610220001_mvp.sql`](../supabase/migrations/202610220001_mvp.sql) **once**, before starting the updated app. It creates the tables if absent, adds missing MVP columns to existing tables, enables ownership policies, and installs `save_receipt` and `receipt_totals`.

The migration is transactional and intended for the original receipt-table layout (UUID receipt IDs). If your hosted schema differs, review it before applying. Existing rows are preserved. Rows with no `user_id` become invisible to app users; assign them to their correct owner through an administrator rather than relaxing the policies. New constraints validate new/changed data without requiring old rows to pass immediately. Keep a database backup before applying a schema change to an existing project.

`save_receipt` saves the receipt and all its items in a single transaction. A request ID makes retries of the same save return the same receipt. Ownership is derived from `auth.uid()`; both tables enforce row-level security, including restrictive ownership policies that constrain older permissive policies.

Enable email/password authentication. With email confirmation enabled, users must confirm their email before signing in. Configure the confirmation redirect/site URL in Supabase for your application. This MVP has users return to the app and sign in manually after confirmation; it does not handle email deep links.

Use the project URL and **public anon/publishable key** in the configurations below. Never put a service-role key or Google credentials in `EXPO_PUBLIC_*` variables.

## 2. Google Cloud

Use a billing-enabled Google Cloud project:

1. Enable Document AI and Vertex AI APIs.
2. Create a Document AI OCR processor and record its ID and location (for example, `us`).
3. Give the backend identity permission to process documents and use Vertex AI (Document AI API User and Vertex AI User are the usual roles).
4. Configure Application Default Credentials for local development, for example with `gcloud auth application-default login`. Alternatively, set `GOOGLE_APPLICATION_CREDENTIALS` to a server-only service account JSON file. On hosted Google infrastructure, use an attached service account.
5. Ensure the configured Gemini model is available to your project and region. Both are configurable in `.env`.

Receipt images are sent to Document AI and extracted text is sent to Gemini. The API deletes its temporary images on success or failure and does not write parsed receipts to a shared JSON file.

## 3. Backend

Python 3.11 or newer is recommended. From the `receipt-tracker-project` directory:

```sh
python3 -m venv venv
source venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
```

Edit `.env` with your real Supabase URL/public key, Google project, processor ID, and regions. Do not overwrite an existing working `.env`; copy only missing settings from the example.

Start development mode:

```sh
uvicorn server:app --host 0.0.0.0 --port 8000 --reload
```

Check `http://localhost:8000/health`; it should return `{"status":"ok"}`. This verifies the process is running, not cloud credentials or database configuration. API docs are at `/docs`.

`POST /api/parse-receipt` accepts multipart field `file` and requires `Authorization: Bearer <Supabase user access token>`. It verifies the token with Supabase, checks image signatures, caps image content at 10 MB, permits five scan attempts per user per minute, and runs at most two parsing operations at once per process. Cloud failures return a user-facing message rather than raw provider errors.

Native mobile clients do not require CORS. For browser clients, add exact origins to `ALLOWED_ORIGINS`, separated by commas. Browser support is not part of the verified MVP.

## 4. Mobile app

Use Node 24 LTS for the frontend (`frontend/.nvmrc` records the version). If you use nvm, run `nvm install` and `nvm use` from `frontend/`. Node 25 is outside the supported SDK 58 engine range.

In another terminal:

```sh
cd frontend
npm ci
cp .env.example .env.local
```

Fill in the Supabase public settings and `EXPO_PUBLIC_API_URL`. Preserve any existing `.env.local`; add the API URL if it is missing.

The API URL is the **base URL**, for example `http://192.168.1.25:8000`, without `/api/parse-receipt`:

- Physical phone: use your computer's LAN IP; phone and computer must be on the same network and port 8000 must be reachable.
- iOS simulator: `http://localhost:8000`.
- Android emulator: `http://10.0.2.2:8000`.
- Hosted backend: use its HTTPS URL.

Then run:

```sh
npx expo start --clear
```

Open with a compatible Expo Go build or development build. Restart Expo after changing environment variables. Expo's tunnel serves the app bundle; it does not make a private backend URL reachable from outside your network.

## MVP smoke test

1. Create an account, confirm the email if required, and sign in.
2. Choose a clear USD receipt photo. Review the extracted date, total, tax, and items; correct OCR mistakes.
3. Save. Repeated taps should not duplicate it. Home should show the receipt and updated totals.
4. Tap the receipt to see its items. Restart the app to check session persistence.
5. Sign in as a second account. It should see none of the first account's receipts or items.
6. Try an invalid amount/date and an oversized or unsupported image; verify a useful error appears.

The AI output is a draft. Review before saving; the application validates structure and amounts, but cannot guarantee OCR accuracy or reconcile every receipt's coupons and taxes.

## Automated checks

From the project directory, with backend dependencies installed:

```sh
python -m unittest discover -s tests -v
cd frontend
npm test
npx expo export --platform ios --output-dir /tmp/spendle-ios-export
```

Backend tests mock cloud services and cover authentication, limits, temporary-file cleanup, provider failures, and schema validation. Frontend tests cover monetary validation, dates, and payloads. [`tests/database.sql`](../tests/database.sql) checks transactions, retry deduplication, totals, and ownership on a **disposable** PostgreSQL database with the migration applied; see its header. It is not a production migration.

## Deployment

Run the API behind HTTPS with the environment configured for the host:

```sh
uvicorn server:app --host 0.0.0.0 --port 8000 --workers 1
```

Set an ingress body limit around 11 MB (allowing multipart overhead) and a request timeout of at least 180 seconds. The API also caps the request stream at 11 MB before multipart parsing; the ingress limit rejects oversized requests before they reach Python. The current scan limiter and concurrency cap are in memory, so use one API process/replica for the MVP; add shared rate limiting before scaling horizontally. These are short-window limits, not daily spending quotas. Set cloud budgets/alerts for operating cost visibility.

Apply the database migration before distributing the updated app, set `EXPO_PUBLIC_API_URL` to the deployed HTTPS base URL, and rebuild the app. Run the smoke test against the hosted services before release. Deployment, app-store packaging, and live service verification are separate from local code validation.

The Supabase JavaScript dependency is pinned to 2.106.1. Native Metro resolution uses its CommonJS build to avoid a known Hermes failure in the ESM telemetry import ([upstream fix and explanation](https://github.com/supabase/supabase-js/pull/2393)). Keep `metro.config.js` until upgrading to a version whose native exports have been verified by a release export.

## Troubleshooting

- **Network request failed:** check the phone's API URL, Wi-Fi, backend process, firewall, and HTTPS for a distributed build.
- **Function not found / database error:** apply the SQL migration to the same Supabase project configured in the app.
- **401:** sign in again and verify backend/frontend use the same Supabase project.
- **502 during scanning:** check backend logs and Google credentials, permissions, processor region, and model availability.
- **HEIC image rejected:** export as JPEG/PNG before selecting. Renaming a file is insufficient.
- **No old receipts visible:** inspect their ownership as an administrator; do not disable row-level security.

Optional CLI usage: `python main.py /path/to/receipt.jpg` prints the parsed result. Add `--save --request-id <stable-unique-id>` and set `SUPABASE_ACCESS_TOKEN` to a signed-in user's token to save through the same transactional function. Reuse that ID when retrying.

Implementation references: [Supabase database functions](https://supabase.com/docs/guides/database/functions), [row-level security](https://supabase.com/docs/guides/database/postgres/row-level-security), and [React Native authentication](https://supabase.com/docs/guides/auth/quickstarts/react-native).
