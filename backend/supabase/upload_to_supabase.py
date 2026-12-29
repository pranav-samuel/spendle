"""Use the same authenticated, atomic save operation as the mobile app."""
import os
import uuid
from supabase import create_client


def upload_receipt(data: dict, access_token: str, request_id: str = None):
    client = create_client(os.environ['SUPABASE_URL'], os.environ['SUPABASE_ANON_KEY'])
    client.postgrest.auth(access_token)
    return client.rpc('save_receipt', {
        'payload': data, 'request_id': request_id or str(uuid.uuid4()),
    }).execute().data
