const http = require('http');
const makeWASocket = require('@whiskeysockets/baileys').default;
const {
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion
} = require('@whiskeysockets/baileys');
const pino = require('pino');

// ---------- CONFIG ----------
const KEEP_ONLINE_MS = 10 * 1000;
const AUTO_VIEW_STATUS = true;
const AUTO_READ_MESSAGES = false;
const AUTH_DIR = './auth_info';
const PHONE_NUMBER = '254708795319'; // your number, no +

const FRIENDLY_EMOJIS = ['🎅', '💎', '❤️', '🔥', '✨'];
// ----------------------------

// --- HTTP server for Render ---
const PORT = process.env.PORT || 10000;
http.createServer((req, res) => {
  res.writeHead(200);
  res.end('Bot is alive');
}).listen(PORT, '0.0.0.0', () => {
  console.log('HTTP server listening on port', PORT);
});

async function startBot() {
  const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR);
  const { version } = await fetchLatestBaileysVersion();
  console.log('Using Baileys version:', version);

  const sock = makeWASocket({
    version,
    auth: state,
    logger: pino({ level: 'silent' }),
    browser: ['Ubuntu', 'Chrome', '20.0.04']
  });

  sock.ev.on('creds.update', saveCreds);

  // Pairing code only (no QR)
  if (!sock.authState.creds.registered) {
    setTimeout(async () => {
      try {
        const code = await sock.requestPairingCode(PHONE_NUMBER);
        console.log('PAIRING CODE:', code);
      } catch (e) {
        console.error('Pairing error:', e.message);
      }
    }, 3000);
  }

  sock.ev.on('connection.update', (update) => {
    const { connection, lastDisconnect } = update;

    if (connection === 'close') {
      const statusCode = lastDisconnect?.error?.output?.statusCode;
      const shouldReconnect = statusCode !== DisconnectReason.loggedOut;
      console.log('Connection closed. Reconnecting:', shouldReconnect);
      if (shouldReconnect) startBot();
      else console.log('Logged out — delete auth_info and re-pair.');
    } else if (connection === 'open') {
      console.log('✅ Connected to WhatsApp');
      keepOnline(sock);
    }
  });

  // Auto-view statuses + react with friendly emojis
  if (AUTO_VIEW_STATUS) {
    sock.ev.on('messages.upsert', async ({ messages }) => {
      for (const msg of messages) {
        try {
          if (msg.key.remoteJid === 'status@broadcast') {
            await sock.readMessages([msg.key]);

            const emoji = FRIENDLY_EMOJIS[Math.floor(Math.random() * FRIENDLY_EMOJIS.length)];
            await sock.sendMessage('status@broadcast', {
              react: { text: emoji, key: msg.key }
            });

            console.log('Reacted to status:', emoji, 'from', msg.key.participant);
          } else if (AUTO_READ_MESSAGES && !msg.key.fromMe) {
            await sock.readMessages([msg.key]);
          }
        } catch (e) {
          console.error('Status react error:', e.message);
        }
      }
    });
  }

  return sock;
}

function keepOnline(sock) {
  setInterval(async () => {
    try {
      await sock.sendPresenceUpdate('available');
    } catch (e) {
      console.error('Presence update failed:', e.message);
    }
  }, KEEP_ONLINE_MS);
}

startBot().catch((e) => console.error('Fatal:', e));
