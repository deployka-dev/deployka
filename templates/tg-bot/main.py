import asyncio
import os
from aiogram import Bot, Dispatcher
from aiogram.filters import CommandStart
from aiogram.types import Message

bot = Bot(token=os.environ['BOT_TOKEN'])
dp = Dispatcher()

@dp.message(CommandStart())
async def start(message: Message):
    await message.answer('Deployka bot is live')

@dp.message()
async def echo(message: Message):
    await message.answer(message.text or 'ok')

async def main():
    # Switch to polling without discarding updates already waiting in Telegram.
    await bot.delete_webhook(drop_pending_updates=False)
    await dp.start_polling(bot)

if __name__ == '__main__':
    asyncio.run(main())
