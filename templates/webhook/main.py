import hmac
import os
from fastapi import FastAPI, Header, HTTPException
app = FastAPI()

@app.post('/webhook')
def webhook(secret_key: str | None = Header(default=None, alias='X-Webhook-Secret')):
    expected = os.environ.get('SECRET_KEY', '')
    if not expected:
        raise HTTPException(status_code=503, detail='Webhook secret is not configured')
    if secret_key is None or not hmac.compare_digest(secret_key.encode(), expected.encode()):
        raise HTTPException(status_code=401, detail='Invalid webhook secret')
    return {'ok': True}
