FROM mcr.microsoft.com/dotnet/sdk:8.0
WORKDIR /app
COPY . .
RUN dotnet restore app.csproj
EXPOSE 8000
CMD ["dotnet", "run", "--project", "app.csproj", "--no-launch-profile"]
