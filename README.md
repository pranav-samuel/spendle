# Spendle

A mobile receipt tracker. Pick a photo of a receipt, check the extracted details, and save it to your private account.

## Features

- Email sign-in
- Receipt scanning from your photo library
- Review and correct the results before saving
- Spending and savings totals, plus your five latest receipts

USD receipts only (JPEG, PNG or WebP, up to 10 MB).

## Built with

- **App:** React Native (Expo)
- **API:** Python, FastAPI
- **AI:** Google Document AI and Gemini
- **Database and auth:** Supabase

## Setup

You need Python 3.11+, Node 24, a Supabase project, and a Google Cloud project with billing, the Document AI and Vertex AI APIs, and a Document AI OCR processor.

**1. Database:** run `supabase/migrations/202610220001_mvp.sql` once in the Supabase SQL editor.

**2. Backend**

```sh
python3 -m venv venv
source venv/bin/activate
pip install -r requirements.txt
cp .env.example .env        # fill in your values
gcloud auth application-default login
uvicorn server:app --host 0.0.0.0 --port 8000
```

**3. App**

```sh
cd frontend
npm ci
cp .env.example .env.local  # fill in your values
npx expo start
```

On a physical phone, set `EXPO_PUBLIC_API_URL` to your computer's LAN address.

## Tests

```sh
python -m unittest discover -s tests
cd frontend && npm test
```

More detail is in the [development guide](docs/DEVELOPMENT.md).
