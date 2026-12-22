import asyncio
import os
from aiogram import Bot, Dispatcher
from aiogram.types import Message
from openai import OpenAI

bot = Bot(token=os.environ['BOT_TOKEN'])
dp = Dispatcher()
client = OpenAI(api_key=os.environ['OPENAI_API_KEY'])

@dp.message()
async def chat(message: Message):
    resp = client.chat.completions.create(
        model='gpt-4o-mini',
        messages=[{'role': 'user', 'content': message.text or ''}],
    )
    await message.answer(resp.choices[0].message.content or '...')

async def main():
    await dp.start_polling(bot)

if __name__ == '__main__':
    asyncio.run(main())
