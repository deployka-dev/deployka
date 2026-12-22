import asyncio
import os
import sqlite3
from aiogram import Bot, Dispatcher
from aiogram.filters import CommandStart
from aiogram.types import Message

db = sqlite3.connect('/data/bot.db')
db.execute('CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY, messages INTEGER DEFAULT 0)')
db.commit()

bot = Bot(token=os.environ['BOT_TOKEN'])
dp = Dispatcher()

@dp.message(CommandStart())
async def start(message: Message):
    db.execute('INSERT OR IGNORE INTO users (id) VALUES (?)', (message.from_user.id,))
    db.commit()
    await message.answer('Welcome! Your data is saved in SQLite.')

@dp.message()
async def echo(message: Message):
    db.execute('UPDATE users SET messages = messages + 1 WHERE id = ?', (message.from_user.id,))
    db.commit()
    count = db.execute('SELECT messages FROM users WHERE id = ?', (message.from_user.id,)).fetchone()[0]
    await message.answer(f'Message #{count} received')

async def main():
    await bot.delete_webhook(drop_pending_updates=False)
    await dp.start_polling(bot)

if __name__ == '__main__':
    asyncio.run(main())
