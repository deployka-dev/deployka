using Discord;
using Discord.WebSocket;

var config = new DiscordSocketConfig {
    GatewayIntents = GatewayIntents.Guilds | GatewayIntents.GuildMessages | GatewayIntents.MessageContent
};
var client = new DiscordSocketClient(config);
client.Log += msg => { Console.WriteLine(msg.ToString()); return Task.CompletedTask; };
client.MessageReceived += async message => {
    if (message.Author.IsBot) return;
    if (message.Content == "!ping") await message.Channel.SendMessageAsync("pong");
};
await client.LoginAsync(TokenType.Bot, Environment.GetEnvironmentVariable("DISCORD_TOKEN"));
await client.StartAsync();
await Task.Delay(-1);
