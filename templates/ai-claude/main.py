import asyncio
import os
from aiogram import Bot, Dispatcher
from aiogram.types import Message
from anthropic import Anthropic

bot = Bot(token=os.environ['BOT_TOKEN'])
dp = Dispatcher()
client = Anthropic(api_key=os.environ['ANTHROPIC_API_KEY'])

@dp.message()
async def chat(message: Message):
    resp = client.messages.create(
        model='claude-3-5-haiku-latest',
        max_tokens=1024,
        messages=[{'role': 'user', 'content': message.text or ''}],
    )
    await message.answer(resp.content[0].text)

async def main():
    await dp.start_polling(bot)

if __name__ == '__main__':
    asyncio.run(main())
