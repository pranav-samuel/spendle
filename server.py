"""Authenticated receipt parsing API. Run with uvicorn server:app."""
import logging
import os
import tempfile
import threading
import time
from collections import defaultdict, deque
from contextlib import contextmanager
from pathlib import Path

import httpx
from dotenv import load_dotenv
from fastapi import Depends, FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from starlette.responses import JSONResponse

load_dotenv(Path(__file__).with_name('.env'))
from backend.ocr.extract_text import extract_text_from_image
from backend.nlp.parse_receipt import send_text_to_gemini

class RequestSizeLimit:
    """Bound the request stream before multipart parsing can spool it to disk."""
    def __init__(self, app, limit=11 * 1024 * 1024):
        self.app, self.limit = app, limit

    async def __call__(self, scope, receive, send):
        if scope['type'] != 'http':
            return await self.app(scope, receive, send)
        headers = dict(scope.get('headers', []))
        try:
            length = int(headers.get(b'content-length', b'0'))
        except ValueError:
            return await JSONResponse({'detail': 'Invalid content length.'}, status_code=400)(scope, receive, send)
        if length > self.limit:
            return await JSONResponse({'detail': 'Request is too large. Images must be 10 MB or smaller.'}, status_code=413)(scope, receive, send)
        received = 0

        async def limited_receive():
            nonlocal received
            message = await receive()
            received += len(message.get('body', b''))
            if received > self.limit:
                raise HTTPException(413, 'Request is too large. Images must be 10 MB or smaller.')
            return message
        await self.app(scope, limited_receive, send)


logger = logging.getLogger(__name__)
app = FastAPI(title='Spendle')
app.add_middleware(RequestSizeLimit)
origins = [value.strip() for value in os.getenv('ALLOWED_ORIGINS', '').split(',') if value.strip()]
app.add_middleware(CORSMiddleware, allow_origins=origins, allow_credentials=False,
                   allow_methods=['GET', 'POST'], allow_headers=['Authorization', 'Content-Type'])
MAX_UPLOAD_BYTES = 10 * 1024 * 1024
bearer = HTTPBearer(auto_error=False)
_calls = defaultdict(deque)
_lock = threading.Lock()
_slots = threading.BoundedSemaphore(2)


def authenticated_user(credentials: HTTPAuthorizationCredentials = Depends(bearer)) -> str:
    if not credentials or credentials.scheme.lower() != 'bearer':
        raise HTTPException(401, 'Please sign in to scan a receipt.')
    url, key = os.getenv('SUPABASE_URL'), os.getenv('SUPABASE_ANON_KEY')
    if not url or not key:
        raise HTTPException(503, 'Authentication is not configured on the server.')
    try:
        response = httpx.get(f"{url.rstrip('/')}/auth/v1/user", headers={
            'apikey': key, 'Authorization': f'Bearer {credentials.credentials}'}, timeout=10)
        if response.status_code in (401, 403):
            raise HTTPException(401, 'Your session expired. Please sign in again.')
        response.raise_for_status()
        return response.json()['id']
    except (httpx.HTTPError, KeyError, ValueError):
        logger.exception('Authentication service failed')
        raise HTTPException(503, 'Authentication is temporarily unavailable.') from None


@contextmanager
def parsing_slot(user_id):
    now = time.monotonic()
    with _lock:
        for key in list(_calls):
            while _calls[key] and _calls[key][0] <= now - 60:
                _calls[key].popleft()
            if not _calls[key]:
                del _calls[key]
        if len(_calls[user_id]) >= 5:
            raise HTTPException(429, 'Please wait a minute before scanning again.', headers={'Retry-After': '60'})
        _calls[user_id].append(now)
    if not _slots.acquire(blocking=False):
        raise HTTPException(503, 'Scanner is busy. Please try again shortly.')
    try:
        yield
    finally:
        _slots.release()


def image_suffix(header: bytes) -> str:
    if header.startswith(b'\x89PNG\r\n\x1a\n'):
        return '.png'
    if header.startswith(b'\xff\xd8\xff'):
        return '.jpg'
    if header.startswith(b'RIFF') and header[8:12] == b'WEBP':
        return '.webp'
    raise HTTPException(400, 'Upload a JPEG, PNG, or WebP image. HEIC images must be converted first.')


@app.get('/health')
def health():
    return {'status': 'ok'}


# A synchronous endpoint runs cloud SDK calls in FastAPI's worker pool.
@app.post('/api/parse-receipt')
def parse_receipt_endpoint(file: UploadFile = File(...), user_id: str = Depends(authenticated_user)):
    try:
        with parsing_slot(user_id):
            header = file.file.read(12)
            suffix = image_suffix(header)
            file.file.seek(0)
            with tempfile.TemporaryDirectory(prefix='spendle-') as directory:
                image_path = Path(directory) / f'receipt{suffix}'
                size = 0
                with image_path.open('wb') as target:
                    while chunk := file.file.read(64 * 1024):
                        size += len(chunk)
                        if size > MAX_UPLOAD_BYTES:
                            raise HTTPException(413, 'Receipt image must be 10 MB or smaller.')
                        target.write(chunk)
                text = extract_text_from_image(str(image_path))
                if not text or text == 'No text found.':
                    raise HTTPException(422, 'No receipt text found. Try a clearer photo.')
                return send_text_to_gemini(text)
    except HTTPException:
        raise
    except Exception:
        logger.exception('Receipt parsing failed')
        raise HTTPException(502, 'Could not read this receipt. Try a clearer photo or try again later.') from None
    finally:
        file.file.close()
