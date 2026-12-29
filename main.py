"""Optional CLI: python main.py receipt.jpg [--save --request-id unique-id]."""
import argparse
import json
import os
from pathlib import Path
from dotenv import load_dotenv

load_dotenv(Path(__file__).with_name('.env'))
from backend.ocr.extract_text import extract_text_from_image
from backend.nlp.parse_receipt import send_text_to_gemini
from backend.supabase.upload_to_supabase import upload_receipt


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('image', type=Path)
    parser.add_argument('--save', action='store_true')
    parser.add_argument('--request-id', help='Reuse the same ID when retrying a save')
    args = parser.parse_args()
    if not args.image.is_file():
        parser.error('Image file does not exist')
    if args.save and not os.getenv('SUPABASE_ACCESS_TOKEN'):
        parser.error('Set SUPABASE_ACCESS_TOKEN to a signed-in user access token to save')
    data = send_text_to_gemini(extract_text_from_image(str(args.image)))
    print(json.dumps(data, indent=2))
    if args.save:
        print('Saved receipt:', upload_receipt(data, os.environ['SUPABASE_ACCESS_TOKEN'], args.request_id))


if __name__ == '__main__':
    main()
