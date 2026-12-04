import test from 'node:test';
import assert from 'node:assert/strict';
import { createTelegramWebhookHandler } from '../../netlify/functions/telegram-webhook.js';

const env = {
  TELEGRAM_BOT_TOKEN: '123456:fake-bot-token',
  TELEGRAM_ALLOWED_CHAT_ID: '-100123456789',
  TELEGRAM_WEBHOOK_SECRET: 'private_webhook_secret_123',
  GEMINI_API_KEY: 'fake-gemini-key',
};

function telegramEvent(text: string, chatId = env.TELEGRAM_ALLOWED_CHAT_ID, secret = env.TELEGRAM_WEBHOOK_SECRET) {
  return {
    httpMethod: 'POST',
    headers: { 'x-telegram-bot-api-secret-token': secret },
    body: JSON.stringify({
      update_id: 100,
      message: {
        message_id: 10,
        chat: { id: chatId },
        from: { username: 'owner-test' },
        text,
      },
    }),
  };
}

function captureSender(messages: string[]) {
  return async ({ text }: { text: string }) => { messages.push(text); };
}

test('rejects a different chat ID without sending a reply or calling Gemini', async () => {
  const replies: string[] = [];
  let generated = false;
  const handler = createTelegramWebhookHandler({
    env,
    sendTelegram: captureSender(replies),
    generateGemini: async () => { generated = true; return { text: 'should not run' }; },
    getPersistence: async () => null,
  });

  const response = await handler(telegramEvent('/ide Daily Faith', '-100999999999'));
  assert.equal(response.statusCode, 200);
  assert.equal(replies.length, 0);
  assert.equal(generated, false);
});

test('rejects a request without the configured Telegram webhook secret', async () => {
  const replies: string[] = [];
  const handler = createTelegramWebhookHandler({
    env,
    sendTelegram: captureSender(replies),
    getPersistence: async () => null,
  });
  const response = await handler(telegramEvent('/bantu', env.TELEGRAM_ALLOWED_CHAT_ID, 'wrong-secret'));
  assert.equal(response.statusCode, 200);
  assert.equal(replies.length, 0);
});

test('/start and /bantu return help without Firebase Admin configured', async () => {
  const replies: string[] = [];
  const handler = createTelegramWebhookHandler({
    env,
    sendTelegram: captureSender(replies),
    getPersistence: async () => null,
  });

  const response = await handler(telegramEvent('/start'));
  assert.equal(response.statusCode, 200);
  assert.match(replies[0], /\/status/);
  assert.match(replies[0], /\/renungan/);
  assert.match(replies[0], /\/ide/);
  assert.match(replies[0], /\/setujui/);
  assert.match(replies[0], /sinkronisasi Firestore belum aktif/i);
});

test('/status reports cloud mode and Gemini readiness without Firebase Admin', async () => {
  const replies: string[] = [];
  const handler = createTelegramWebhookHandler({
    env,
    sendTelegram: captureSender(replies),
    getPersistence: async () => null,
  });

  const response = await handler(telegramEvent('/status'));
  assert.equal(response.statusCode, 200);
  assert.match(replies[0], /Mode: 100% AI Cloud/);
  assert.match(replies[0], /Gemini API: Siap/);
  assert.match(replies[0], /Firebase Admin: Belum aktif/);
  assert.match(replies[0], /sinkronisasi Firestore belum aktif/i);
});

test('/ide works without Firebase Admin and returns five ideas', async () => {
  const replies: string[] = [];
  let receivedPrompt = '';
  const handler = createTelegramWebhookHandler({
    env,
    sendTelegram: captureSender(replies),
    getPersistence: async () => null,
    generateGemini: async ({ prompt }: { prompt: string }) => {
      receivedPrompt = prompt;
      return { text: '1. Judul satu\n2. Judul dua\n3. Judul tiga\n4. Judul empat\n5. Judul lima', model: 'gemini-test' };
    },
  });

  const response = await handler(telegramEvent('/ide Bible Stories 3D'));
  assert.equal(response.statusCode, 200);
  assert.match(receivedPrompt, /Bible Stories 3D/);
  assert.match(replies[0], /1\. Judul satu/);
  assert.match(replies[0], /5\. Judul lima/);
  assert.match(replies[0], /sinkronisasi Firestore belum aktif/i);
});

test('/renungan saves a Firestore-ready draft and exposes its approval ID', async () => {
  const replies: string[] = [];
  const saved: Array<Record<string, unknown>> = [];
  const generatedJson = JSON.stringify({
    title: 'Tetap Berharap',
    bibleReference: 'Mazmur 27:14',
    draft: 'Isi renungan singkat tentang pengharapan.',
    reflection: 'Tetap tekun dalam doa.',
    prayer: 'Tuhan, kuatkanlah iman kami.',
    seoTitles: {
      id: 'Tetap Berharap kepada Tuhan',
      en: 'Keep Hope in God',
      es: 'Mantén la Esperanza en Dios',
    },
  });
  const persistence = {
    recordCommand: async () => undefined,
    saveDraft: async (draft: Record<string, unknown>) => { saved.push(draft); },
  };
  const handler = createTelegramWebhookHandler({
    env,
    sendTelegram: captureSender(replies),
    getPersistence: async () => persistence,
    generateGemini: async () => ({ text: generatedJson, model: 'gemini-test' }),
  });

  const response = await handler(telegramEvent('/renungan Pengharapan di tengah kesulitan'));
  assert.equal(response.statusCode, 200);
  assert.equal(saved.length, 1);
  assert.match(String(saved[0].id), /^tg_/);
  assert.match(replies[0], /ID Tugas: tg_/);
  assert.match(replies[0], /SEO EN: Keep Hope in God/);
  assert.match(replies[0], /\/setujui tg_/);
  assert.match(replies[0], /sudah disinkronkan/i);
});

test('/renungan still responds when Firebase Admin is not configured', async () => {
  const replies: string[] = [];
  const handler = createTelegramWebhookHandler({
    env,
    sendTelegram: captureSender(replies),
    getPersistence: async () => null,
    generateGemini: async () => ({
      text: JSON.stringify({
        title: 'Pengharapan',
        bibleReference: 'Roma 15:13',
        draft: 'Draf renungan singkat.',
        reflection: 'Percayalah.',
        prayer: 'Tuhan, pimpin kami.',
        seoTitles: { id: 'ID title', en: 'EN title', es: 'ES title' },
      }),
      model: 'gemini-test',
    }),
  });

  const response = await handler(telegramEvent('/renungan Pengharapan'));
  assert.equal(response.statusCode, 200);
  assert.match(replies[0], /draf belum tersinkronisasi ke Firestore/i);
  assert.match(replies[0], /\/setujui tg_/);
});

test('/setujui changes a pending Telegram task to approved', async () => {
  const replies: string[] = [];
  let approvedId = '';
  const handler = createTelegramWebhookHandler({
    env,
    sendTelegram: captureSender(replies),
    getPersistence: async () => ({
      recordCommand: async () => undefined,
      approveTask: async (id: string) => {
        approvedId = id;
        return { ok: true, alreadyApproved: false, title: 'Renungan Minggu Ini' };
      },
    }),
  });

  const response = await handler(telegramEvent('/setujui tg_test_1234'));
  assert.equal(response.statusCode, 200);
  assert.equal(approvedId, 'tg_test_1234');
  assert.match(replies[0], /approved \/ siap produksi/);
  assert.match(replies[0], /Dalam Produksi/);
});

test('returns HTTP 200 even when internal processing or Telegram sending fails', async () => {
  const handler = createTelegramWebhookHandler({
    env,
    sendTelegram: async () => { throw new Error('network failure'); },
    getPersistence: async () => null,
  });
  const response = await handler(telegramEvent('/bantu'));
  assert.equal(response.statusCode, 200);
  assert.equal(response.body, 'OK');

  const malformed = await handler({ httpMethod: 'POST', headers: {}, body: '{invalid' });
  assert.equal(malformed.statusCode, 200);
});
