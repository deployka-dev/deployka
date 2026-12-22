import os
import time
from datetime import datetime, timezone
from croniter import croniter
import requests
from bs4 import BeautifulSoup

URL = os.environ.get('URL', 'https://example.com')

def job():
    resp = requests.get(URL, timeout=15)
    soup = BeautifulSoup(resp.text, 'html.parser')
    title = soup.title.string if soup.title else '(no title)'
    print(f'Fetched {URL}: {title}')

expression = os.environ.get('SCHEDULE', '*/5 * * * *').strip()
if len(expression.split()) != 5 or not croniter.is_valid(expression):
    raise ValueError('SCHEDULE must be a valid 5-field cron expression in UTC')
job()
while True:
    now = datetime.now(timezone.utc)
    next_run = croniter(expression, now).get_next(datetime)
    time.sleep(max(0, (next_run - now).total_seconds()))
    job()
