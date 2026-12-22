import asyncio
import importlib.util
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

ROOT = Path(__file__).parent
spec = importlib.util.spec_from_file_location("guide_bot", ROOT / "bot.py")
bot = importlib.util.module_from_spec(spec)
spec.loader.exec_module(bot)


class GuideBotTests(unittest.TestCase):
    def test_counter_survives_new_process_without_storing_user_data(self):
        with tempfile.TemporaryDirectory() as folder:
            database = Path(folder) / "nested" / "bot.db"
            self.assertEqual(bot.record_start(database), 1)
            env = {**os.environ, "DB_PATH": str(database)}
            output = subprocess.check_output([sys.executable, "-c", "import bot; print(bot.record_start(bot.storage_path()))"], cwd=ROOT, env=env, text=True)
            self.assertEqual(output.strip(), "2")

    def test_start_handler_uses_env_path_and_answers_without_bot_api(self):
        with tempfile.TemporaryDirectory() as folder, patch.dict(os.environ, {"DB_PATH": str(Path(folder) / "bot.db")}):
            message = SimpleNamespace(answer=AsyncMock())
            asyncio.run(bot.start(message))
            message.answer.assert_awaited_once_with("Bot is running. Saved /start count: 1")


if __name__ == "__main__":
    unittest.main()
