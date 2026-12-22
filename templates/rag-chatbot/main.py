import asyncio
import os
from collections import defaultdict
from aiogram import Bot, Dispatcher
from aiogram.types import Message
from openai import OpenAI

# Lite memory: keeps the last few turns per chat in-process (not a real
# vector DB / retrieval pipeline — good enough for a short conversation).
bot = Bot(token=os.environ['BOT_TOKEN'])
dp = Dispatcher()
client = OpenAI(api_key=os.environ['API_KEY'])
history = defaultdict(list)

@dp.message()
async def chat(message: Message):
    chat_id = message.chat.id
    history[chat_id].append({'role': 'user', 'content': message.text or ''})
    history[chat_id] = history[chat_id][-10:]
    resp = client.chat.completions.create(model='gpt-4o-mini', messages=history[chat_id])
    reply = resp.choices[0].message.content or '...'
    history[chat_id].append({'role': 'assistant', 'content': reply})
    await message.answer(reply)

async def main():
    await dp.start_polling(bot)

if __name__ == '__main__':
    asyncio.run(main())
