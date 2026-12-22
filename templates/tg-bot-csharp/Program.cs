using Telegram.Bot;
using Telegram.Bot.Types;

var token = Environment.GetEnvironmentVariable("BOT_TOKEN");
var bot = new TelegramBotClient(token!);
bot.OnMessage += async (message, type) => {
    if (message.Text is not null)
        await bot.SendMessage(message.Chat, message.Text);
};
Console.WriteLine("Bot running");
await Task.Delay(-1);
