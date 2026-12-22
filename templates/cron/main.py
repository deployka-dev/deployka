import os
import time
from datetime import datetime, timezone
from croniter import croniter

def job():
    print('Running scheduled task...')

expression = os.environ.get('SCHEDULE', '*/5 * * * *').strip()
if len(expression.split()) != 5 or not croniter.is_valid(expression):
    raise ValueError('SCHEDULE must be a valid 5-field cron expression in UTC')
job()
while True:
    now = datetime.now(timezone.utc)
    next_run = croniter(expression, now).get_next(datetime)
    time.sleep(max(0, (next_run - now).total_seconds()))
    job()
