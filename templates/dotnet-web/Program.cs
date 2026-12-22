var builder = WebApplication.CreateBuilder(args);
var app = builder.Build();
app.MapGet("/", () => Results.Content("<h1>Deployka ASP.NET app is live</h1>", "text/html"));
app.Run("http://0.0.0.0:8000");
