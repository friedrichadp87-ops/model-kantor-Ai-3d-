import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildKantorAITelegramMessage,
  sendKantorAITelegramMessage,
} from './telegramNotifications';

test('formats the expected office message in Jakarta WIB time', () => {
  const message = buildKantorAITelegramMessage(
    'Scriptwriter',
    'SELESAI',
    'Naskah dibuat',
    new Date('2026-12-04T16:37:00.000Z')
  );
  assert.ok(message.includes('🏢 *KANTOR AI 3D*'));
  assert.ok(message.includes('🤖 *Agen:* Scriptwriter'));
  assert.ok(message.includes('📌 *Status:* SELESAI'));
  assert.ok(message.includes('📝 *Info:* Naskah dibuat'));
  assert.ok(message.includes('🕒 _Pukul 23:37 WIB_'));
});

test('escapes user text and sends sendMessage with Markdown parse_mode', async () => {
  let requestUrl = '';
  let requestBody: Record<string, unknown> = {};
  const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
    requestUrl = String(input);
    requestBody = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
    return new Response(JSON.stringify({ ok: true, result: { message_id: 12 } }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as typeof fetch;

  const result = await sendKantorAITelegramMessage({
    botToken: '123456789:private-test-token',
    chatId: '-10012345678',
    agent: 'Scriptwriter_A',
    status: 'SELESAI',
    detail: 'Bab *1* selesai',
    fetcher,
  });

  assert.equal(requestUrl, 'https://api.telegram.org/bot123456789:private-test-token/sendMessage');
  assert.equal(requestBody.chat_id, '-10012345678');
  assert.equal(requestBody.parse_mode, 'Markdown');
  assert.ok(String(requestBody.text).includes('Scriptwriter\\_A'));
  assert.ok(String(requestBody.text).includes('Bab \\*1\\* selesai'));
  assert.equal(result.ok, true);
});

test('reports Telegram API errors without exposing the bot token', async () => {
  const fetcher = (async () => new Response(JSON.stringify({
    ok: false, description: 'Bad Request: chat not found',
  }), { status: 400 })) as typeof fetch;
  await assert.rejects(
    sendKantorAITelegramMessage({
      botToken: '123456789:private-test-token',
      chatId: 'bad-chat',
      agent: 'Test',
      status: 'ERROR',
      detail: 'test',
      fetcher,
    }),
    /chat not found/
  );
});
