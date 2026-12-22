import asyncio
import os
import sqlite3
from pathlib import Path

from aiogram import Bot, Dispatcher
from aiogram.filters import CommandStart
from aiogram.types import Message

dispatcher = Dispatcher()


def storage_path():
    return Path(os.getenv("DB_PATH", "/data/bot.db"))


def record_start(database):
    database.parent.mkdir(parents=True, exist_ok=True)
    with sqlite3.connect(database) as connection:
        connection.execute("CREATE TABLE IF NOT EXISTS counters (id INTEGER PRIMARY KEY, total INTEGER NOT NULL)")
        connection.execute("INSERT OR IGNORE INTO counters VALUES (1, 0)")
        connection.execute("UPDATE counters SET total = total + 1 WHERE id = 1")
        return connection.execute("SELECT total FROM counters WHERE id = 1").fetchone()[0]


@dispatcher.message(CommandStart())
async def start(message: Message):
    total = record_start(storage_path())
    await message.answer(f"Bot is running. Saved /start count: {total}")


async def main():
    async with Bot(token=os.environ["BOT_TOKEN"]) as bot:
        await dispatcher.start_polling(bot)


if __name__ == "__main__":
    asyncio.run(main())
