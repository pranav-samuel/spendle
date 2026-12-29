import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient
from pydantic import ValidationError
import server
from backend.nlp.parse_receipt import ReceiptSchema

PNG = b'\x89PNG\r\n\x1a\n' + b'fake-image'
RECEIPT = {'store_name': 'Market', 'purchase_date': '2026-10-22', 'total_amount': 3,
           'items': [{'raw_item_name': 'APPLE', 'standard_name': 'Apple', 'category': 'Produce',
                      'quantity': 1, 'price': 3}]}


class ApiTests(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(server.app)
        self.paths = []
        server._calls.clear()
        server.app.dependency_overrides[server.authenticated_user] = lambda: 'user-a'

    def tearDown(self):
        server.app.dependency_overrides.clear()
        server._calls.clear()
        for path in self.paths:
            self.assertFalse(Path(path).exists(), 'temporary image was retained')

    def scan(self, image=PNG, filename='receipt.png'):
        return self.client.post('/api/parse-receipt', files={'file': (filename, image, 'image/png')})

    def ocr(self, path):
        self.paths.append(path)
        self.assertEqual(Path(path).read_bytes(), PNG)
        return 'receipt text'

    def test_requires_authentication(self):
        server.app.dependency_overrides.clear()
        self.assertEqual(self.scan().status_code, 401)

    def test_verifies_token_with_auth_service(self):
        from fastapi.security import HTTPAuthorizationCredentials
        token = HTTPAuthorizationCredentials(scheme='Bearer', credentials='test-token')
        with patch.dict('os.environ', {'SUPABASE_URL': 'https://example.test', 'SUPABASE_ANON_KEY': 'key'}):
            response = type('Response', (), {'status_code': 401})()
            with patch('server.httpx.get', return_value=response):
                with self.assertRaises(server.HTTPException) as raised:
                    server.authenticated_user(token)
                self.assertEqual(raised.exception.status_code, 401)

    def test_success_ignores_client_path_and_cleans_up(self):
        with patch('server.extract_text_from_image', side_effect=self.ocr), patch('server.send_text_to_gemini', return_value=RECEIPT):
            response = self.scan(filename='../../receipt.png')
            self.assertEqual(response.status_code, 200)
            self.assertEqual(response.json(), RECEIPT)
            self.assertNotIn('..', self.paths[0])

    def test_cloud_error_is_sanitized_and_cleans_up(self):
        with patch('server.extract_text_from_image', side_effect=self.ocr), patch('server.send_text_to_gemini', side_effect=RuntimeError('private-secret')):
            response = self.scan()
            self.assertEqual(response.status_code, 502)
            self.assertNotIn('private-secret', response.text)

    def test_rejects_invalid_image(self):
        self.assertEqual(self.scan(b'not an image').status_code, 400)

    def test_rejects_oversized_body_before_parsing(self):
        response = self.client.post('/api/parse-receipt', content=b'x',
                                    headers={'Content-Length': str(12 * 1024 * 1024)})
        self.assertEqual(response.status_code, 413)

    def test_rejects_stream_without_content_length(self):
        boundary = 'test-boundary'
        def body():
            yield (f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="receipt.png"\r\nContent-Type: image/png\r\n\r\n').encode()
            yield PNG + b'x' * (12 * 1024 * 1024)
            yield f'\r\n--{boundary}--\r\n'.encode()
        response = self.client.post('/api/parse-receipt', content=body(),
                                    headers={'Content-Type': f'multipart/form-data; boundary={boundary}'})
        self.assertEqual(response.status_code, 413)

    def test_rejects_oversized_image(self):
        with patch('server.MAX_UPLOAD_BYTES', 12):
            self.assertEqual(self.scan().status_code, 413)

    def test_rate_limit(self):
        with patch('server.extract_text_from_image', return_value='text'), patch('server.send_text_to_gemini', return_value=RECEIPT):
            for _ in range(5):
                self.assertEqual(self.scan().status_code, 200)
            self.assertEqual(self.scan().status_code, 429)

    def test_busy_server(self):
        with patch('server._slots.acquire', return_value=False):
            self.assertEqual(self.scan().status_code, 503)

    def test_empty_ocr(self):
        with patch('server.extract_text_from_image', return_value='No text found.'):
            self.assertEqual(self.scan().status_code, 422)

    def test_model_validation(self):
        self.assertEqual(ReceiptSchema.model_validate(RECEIPT).model_dump(mode='json')['purchase_date'], '2026-10-22')
        for changes in [{'purchase_date': '2026-02-30'}, {'total_amount': float('nan')}, {'total_amount': -1}]:
            with self.assertRaises(ValidationError):
                ReceiptSchema.model_validate({**RECEIPT, **changes})
        with self.assertRaises(ValidationError):
            ReceiptSchema.model_validate({**RECEIPT, 'items': [{**RECEIPT['items'][0], 'quantity': 0}]})


if __name__ == '__main__':
    unittest.main()
