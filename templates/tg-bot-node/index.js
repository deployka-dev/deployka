const { Telegraf } = require('telegraf');
const bot = new Telegraf(process.env.BOT_TOKEN);
bot.start((ctx) => ctx.reply('Deployka bot is live'));
bot.on('text', (ctx) => ctx.reply(ctx.message.text));
(async () => {
  await bot.telegram.deleteWebhook({ drop_pending_updates: false });
  await bot.launch();
})();
process.once('SIGINT', () => bot.stop('SIGINT'));
process.once('SIGTERM', () => bot.stop('SIGTERM'));
