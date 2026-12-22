import hashlib
import hmac
import os
from urllib.parse import parse_qsl
from fastapi import FastAPI
from fastapi.responses import HTMLResponse

app = FastAPI()
BOT_TOKEN = os.environ.get('BOT_TOKEN', '')

@app.get('/', response_class=HTMLResponse)
def index():
    return '<h1>Telegram Mini App</h1><p>Backend is live.</p>'

@app.post('/api/validate')
def validate(init_data: str):
    # Verifies Telegram WebApp initData per Telegram's documented algorithm.
    parsed = dict(parse_qsl(init_data))
    received_hash = parsed.pop('hash', '')
    check_string = '\n'.join(f'{k}={v}' for k, v in sorted(parsed.items()))
    secret = hmac.new(b'WebAppData', BOT_TOKEN.encode(), hashlib.sha256).digest()
    digest = hmac.new(secret, check_string.encode(), hashlib.sha256).hexdigest()
    return {'valid': hmac.compare_digest(digest, received_hash)}
