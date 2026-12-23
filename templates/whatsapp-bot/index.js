const fs = require('fs');
const { fetchLatestWaWebVersion, makeWASocket, useMultiFileAuthState, DisconnectReason } = require('@whiskeysockets/baileys');
const qrcode = require('qrcode-terminal');

let reconnectDelay = 2000;
let reconnectTimer = null;
let starting = false;

function scheduleReconnect() {
  const delay = reconnectDelay;
  reconnectDelay = Math.min(reconnectDelay * 2, 30000);
  if (reconnectTimer) clearTimeout(reconnectTimer);
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    start();
  }, delay);
  return delay;
}

async function start() {
  if (starting) return;
  starting = true;
  try {
    const { version } = await fetchLatestWaWebVersion({ signal: AbortSignal.timeout(5000) });
    const { state, saveCreds } = await useMultiFileAuthState('/data/wa-auth');
    const sock = makeWASocket({ auth: state, version });
    let active = true;
    sock.ev.on('creds.update', async () => {
      if (!active) return;
      try {
        await saveCreds();
      } catch (err) {
        console.log(`Failed to save credentials: ${err?.message ?? err}`);
      }
    });
    sock.ev.on('connection.update', (u) => {
      if (u.qr) qrcode.generate(u.qr, { small: true });
      if (u.connection === 'open') reconnectDelay = 2000;
      if (u.connection === 'close') {
        if (!active) return;
        active = false;
        const statusCode = u.lastDisconnect?.error?.output?.statusCode;
        if (statusCode === DisconnectReason.loggedOut) {
          let removed = true;
          try {
            fs.rmSync('/data/wa-auth', { recursive: true, force: true });
          } catch (err) {
            removed = false;
            console.log(`Failed to remove /data/wa-auth: ${err?.message ?? err}`);
          }
          const delay = scheduleReconnect();
          if (removed) {
            console.log(`Device unlinked from WhatsApp. Removed /data/wa-auth; a new QR code follows in ${delay}ms.`);
          } else {
            console.log(`Device unlinked from WhatsApp. A new QR code follows in ${delay}ms.`);
          }
        } else {
          const delay = scheduleReconnect();
          console.log(`Connection closed (${statusCode ?? 'unknown'}), reconnecting in ${delay}ms`);
        }
      }
    });
    sock.ev.on('messages.upsert', async ({ messages }) => {
      try {
        const msg = messages[0];
        if (!msg.key.fromMe && msg.message) {
          await sock.sendMessage(msg.key.remoteJid, { text: 'Got it!' });
        }
      } catch (err) {
        console.log(`Failed to send message: ${err?.message ?? err}`);
      }
    });
  } catch (err) {
    const delay = scheduleReconnect();
    console.log(`Start failed (${err?.message ?? err}); reconnecting in ${delay}ms`);
  } finally {
    starting = false;
  }
}
start();
