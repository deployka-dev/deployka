# WhatsApp Bot (Baileys)

A WhatsApp bot built with Node.js and Baileys. It prints a QR code to the logs and replies `Got it!` to incoming messages. Baileys is an unofficial WhatsApp Web client, so use a number you can afford to lose.

## Environment variables

None.

## Run locally

The login is stored in `/data/wa-auth`, so run the bot in Docker with a mounted folder:

```sh
docker build -t whatsapp-bot .
docker run --rm -v "$PWD/data:/data" whatsapp-bot
```

Scan the QR code in WhatsApp: Settings → Linked Devices → Link a Device. Keep the `data` folder private and out of Git: it gives access to the linked account.

## Deploy on Deployka

From this folder, run:

```sh
npx deployka deploy
```

Review the file list and confirm the upload. Then open the project logs and scan the QR code. The login survives restarts. See https://deployka.dev/en/docs/templates/whatsapp-bot for details.
