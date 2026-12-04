export interface KantorAITelegramInput {
  botToken: string;
  chatId: string;
  agent: string;
  status: string;
  detail: string;
  now?: Date;
  fetcher?: typeof fetch;
}

export interface TelegramApiResponse {
  ok?: boolean;
  description?: string;
  result?: { message_id?: number };
}

function escapeMarkdown(value: string, maxLength = 500): string {
  return String(value ?? '')
    .replace(/[\r\n]+/g, ' ')
    .replace(/([_*\x60\[])/g, '\\$1')
    .slice(0, maxLength);
}

export function buildKantorAITelegramMessage(
  agent: string,
  status: string,
  detail: string,
  now: Date = new Date()
): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Jakarta',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const hour = parts.find((part) => part.type === 'hour')?.value ?? '00';
  const minute = parts.find((part) => part.type === 'minute')?.value ?? '00';
  return [
    '🏢 *KANTOR AI 3D*',
    '🤖 *Agen:* ' + escapeMarkdown(agent, 120),
    '📌 *Status:* ' + escapeMarkdown(status, 80),
    '📝 *Info:* ' + escapeMarkdown(detail, 500),
    '🕒 _Pukul ' + hour + ':' + minute + ' WIB_',
  ].join('\n');
}

export async function sendKantorAITelegramMessage(input: KantorAITelegramInput): Promise<TelegramApiResponse> {
  const botToken = input.botToken.trim();
  const chatId = input.chatId.trim();
  if (!botToken || !chatId) {
    throw new Error('Bot Token dan Chat ID Telegram belum diatur.');
  }

  const fetcher = input.fetcher ?? fetch;
  const response = await fetcher('https://api.telegram.org/bot' + botToken + '/sendMessage', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: chatId,
      text: buildKantorAITelegramMessage(input.agent, input.status, input.detail, input.now),
      parse_mode: 'Markdown',
      disable_web_page_preview: true,
    }),
    signal: AbortSignal.timeout(8000),
  });

  const data = await response.json().catch(() => ({})) as TelegramApiResponse;
  if (!response.ok || data.ok !== true) {
    const description = typeof data.description === 'string' ? data.description.slice(0, 220) : '';
    throw new Error(description || 'Telegram gagal mengirim pesan (HTTP ' + response.status + ').');
  }
  return data;
}
