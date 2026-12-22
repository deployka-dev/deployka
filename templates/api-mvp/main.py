import sqlite3
from fastapi import FastAPI

app = FastAPI()
db = sqlite3.connect('/data/app.db', check_same_thread=False)
db.execute('CREATE TABLE IF NOT EXISTS items (id INTEGER PRIMARY KEY, name TEXT)')
db.commit()

@app.get('/health')
def health():
    return {'status': 'ok'}

@app.get('/items')
def list_items():
    rows = db.execute('SELECT id, name FROM items').fetchall()
    return [{'id': r[0], 'name': r[1]} for r in rows]

@app.post('/items')
def create_item(name: str):
    cur = db.execute('INSERT INTO items (name) VALUES (?)', (name,))
    db.commit()
    return {'id': cur.lastrowid, 'name': name}
