import { randomBytes, timingSafeEqual } from "node:crypto";

const SITE_NAME = "KANTOR AI 3D";
const DEFAULT_FLASH_MODEL = "gemini-3.5-flash-lite";
const CHANNELS = [
  { id: "daily-faith-inspiration", name: "Daily Faith & Inspiration", aliases: ["daily faith", "daily-faith", "faith", "renungan", "inspiration", "inspirasi"], floorId: 1, floorName: "Lantai 1 · Dasar" },
  { id: "bible-stories-3d", name: "Bible Stories 3D", aliases: ["bible stories", "stories", "cerita alkitab", "3d"], floorId: 2, floorName: "Lantai 2 · Studio 3D" },
  { id: "bible-facts-mysteries", name: "Bible Facts & Mysteries", aliases: ["bible facts", "facts", "mysteries", "misteri", "fakta alkitab"], floorId: 3, floorName: "Lantai 3 · Riset & Fakta" },
];

const HTTP_OK = {
  statusCode: 200,
  headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
  body: "OK",
};

let cachedAdminAppPromise;

function getHeader(headers, name) {
  const wanted = name.toLowerCase();
  for (const [key, value] of Object.entries(headers || {})) {
    if (key.toLowerCase() === wanted) return Array.isArray(value) ? value[0] : value;
  }
  return "";
}

function constantTimeMatch(actual, expected) {
  if (typeof actual !== "string" || typeof expected !== "string" || !actual || !expected) return false;
  const a = Buffer.from(actual);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

function newTaskId() {
  return "tg_" + Date.now().toString(36) + "_" + randomBytes(4).toString("hex");
}

function clampText(value, maxLength = 1000) {
  return String(value ?? "").replace(/\u0000/g, "").trim().slice(0, maxLength);
}

function syncNote(persistence) {
  return persistence
    ? "Sinkronisasi Firestore: aktif."
    : "Catatan: sinkronisasi Firestore belum aktif. Isi FIREBASE_SERVICE_ACCOUNT_JSON dan FIREBASE_OWNER_UID di Netlify.";
}

function parseCommand(text) {
  const trimmed = String(text || "").trim();
  if (!trimmed.startsWith("/")) return { command: "", args: "" };
  const [rawCommand, ...rest] = trimmed.split(/\s+/);
  return { command: rawCommand.split("@")[0].toLowerCase(), args: rest.join(" ").trim() };
}

function resolveChannel(input) {
  const normalized = String(input || "").toLowerCase().replace(/[_-]+/g, " ").trim();
  if (!normalized) return null;
  return CHANNELS.find((channel) =>
    channel.name.toLowerCase() === normalized ||
    channel.id.replace(/-/g, " ") === normalized ||
    channel.aliases.some((alias) => alias === normalized || normalized.includes(alias))
  ) || null;
}

function readGeminiKey(env, channelId = "daily-faith-inspiration") {
  const channelKey = channelId === "bible-stories-3d"
    ? env.GEMINI_API_KEY_STORIES_3D
    : channelId === "bible-facts-mysteries"
      ? env.GEMINI_API_KEY_FACTS_MYSTERIES
      : env.GEMINI_API_KEY_DAILY_FAITH;
  return String(channelKey || env.GEMINI_API_KEY || "").trim();
}

async function callGemini(prompt, env, options = {}) {
  const apiKey = readGeminiKey(env, options.channelId);
  if (!apiKey) throw new Error("GEMINI_API_KEY belum diatur di Environment Variables Netlify.");

  const configuredModel = String(env.GEMINI_TELEGRAM_MODEL || DEFAULT_FLASH_MODEL).trim();
  const model = /^[A-Za-z0-9._-]{3,100}$/.test(configuredModel) ? configuredModel : DEFAULT_FLASH_MODEL;
  const response = await fetch(
    "https://generativelanguage.googleapis.com/v1beta/models/" + encodeURIComponent(model) + ":generateContent",
    {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: options.json ? 0.55 : 0.8,
          maxOutputTokens: options.maxOutputTokens || 900,
          ...(options.json ? { responseMimeType: "application/json" } : {}),
        },
      }),
      signal: AbortSignal.timeout(5200),
    }
  );

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const apiMessage = clampText(payload?.error?.message || "Gemini menolak permintaan.", 180);
    throw new Error("Gemini API gagal (HTTP " + response.status + "): " + apiMessage);
  }
  const generated = payload?.candidates?.[0]?.content?.parts
    ?.map((part) => typeof part.text === "string" ? part.text : "")
    .join("\n")
    .trim();
  if (!generated) throw new Error("Gemini belum mengembalikan isi jawaban. Coba ulangi perintah.");
  return { text: generated, model };
}

function parseRenunganJson(text) {
  const cleaned = String(text || "")
    .replace(/^\x60{3}(?:json)?\s*/i, "")
    .replace(/\s*\x60{3}$/, "")
    .trim();
  const firstBrace = cleaned.indexOf("{");
  const lastBrace = cleaned.lastIndexOf("}");
  if (firstBrace < 0 || lastBrace <= firstBrace) throw new Error("Format draf renungan dari Gemini tidak valid.");
  const parsed = JSON.parse(cleaned.slice(firstBrace, lastBrace + 1));
  const seo = parsed.seoTitles || parsed.seo_titles || {};
  const draft = {
    title: clampText(parsed.title || parsed.judul, 180),
    bibleReference: clampText(parsed.bibleReference || parsed.ayat, 120),
    draftText: clampText(parsed.draft || parsed.renungan || parsed.body, 10000),
    reflection: clampText(parsed.reflection || parsed.refleksi, 1500),
    prayer: clampText(parsed.prayer || parsed.doa, 1500),
    seoTitles: {
      id: clampText(seo.id || seo.ID || seo.indonesia, 150),
      en: clampText(seo.en || seo.EN || seo.english, 150),
      es: clampText(seo.es || seo.ES || seo.spanish, 150),
    },
  };
  if (!draft.title || !draft.bibleReference || !draft.draftText ||
      !draft.seoTitles.id || !draft.seoTitles.en || !draft.seoTitles.es) {
    throw new Error("Draf Gemini belum lengkap. Coba jalankan /renungan sekali lagi.");
  }
  return draft;
}

async function getAdminApp(env) {
  if (!env.FIREBASE_SERVICE_ACCOUNT_JSON || !env.FIREBASE_OWNER_UID) return null;
  if (cachedAdminAppPromise) return cachedAdminAppPromise;

  cachedAdminAppPromise = (async () => {
    const serviceAccount = JSON.parse(env.FIREBASE_SERVICE_ACCOUNT_JSON);
    if (!serviceAccount.project_id || !serviceAccount.client_email || !serviceAccount.private_key) {
      throw new Error("Service account JSON tidak lengkap.");
    }
    serviceAccount.private_key = String(serviceAccount.private_key).replace(/\\n/g, "\n");

    const [{ cert, getApps, initializeApp }, { getFirestore }] = await Promise.all([
      import("firebase-admin/app"),
      import("firebase-admin/firestore"),
    ]);
    const appName = "kantor-ai-telegram-webhook";
    const existing = getApps().find((app) => app.name === appName);
    const app = existing || initializeApp({
      credential: cert(serviceAccount),
      projectId: serviceAccount.project_id,
    }, appName);
    return { db: getFirestore(app), ownerUid: String(env.FIREBASE_OWNER_UID).trim() };
  })().catch((error) => {
    cachedAdminAppPromise = undefined;
    throw error;
  });

  return cachedAdminAppPromise;
}

function buildWorkHistoryRecord(ownerUid, taskId, channel, title, theme, draftText, model, stageTitle) {
  const now = new Date().toISOString();
  const isApproval = stageTitle.toLowerCase().includes("disetujui");
  const id = "telegram_" + taskId + (isApproval ? "_approved" : "_draft");
  return {
    id, ownerUid,
    floorId: channel.floorId,
    floorName: channel.floorName,
    channelId: channel.id,
    channelName: channel.name,
    projectId: taskId,
    runId: taskId,
    taskId,
    agentId: "scriptwriter",
    agentName: "Telegram Command Center",
    stageId: isApproval ? "telegram_approval" : "telegram_draft",
    stageTitle,
    eventType: isApproval ? "telegram-approval" : "telegram-renungan",
    phase: "completed",
    title: clampText(title, 240),
    input: clampText(theme, 10000),
    output: clampText(draftText, 18000),
    error: "",
    detail: stageTitle,
    provider: "Gemini",
    model: clampText(model, 120),
    masterBibleActive: false,
    masterBibleSourceName: "",
    createdAt: now,
    completedAt: now,
  };
}

function createFirestorePersistence({ db, ownerUid }) {
  const user = db.collection("users").doc(ownerUid);
  const queue = user.collection("shortsQueue");
  const tasks = user.collection("telegramTasks");
  const history = user.collection("workHistory");
  const commands = user.collection("telegramCommands");

  return {
    async recordCommand({ command, text, username }) {
      const id = newTaskId();
      await commands.doc(id).set({
        id, ownerUid, channel: "telegram",
        command: clampText(command, 50),
        text: clampText(text, 500),
        username: clampText(username, 100),
        createdAt: new Date().toISOString(),
      });
    },

    async getStatus() {
      const [queueSnapshot, taskSnapshot] = await Promise.all([
        queue.orderBy("updatedAt", "desc").limit(4).get(),
        user.collection("agentTasks").orderBy("createdAt", "desc").limit(4).get(),
      ]);
      return {
        queue: queueSnapshot.docs.map((doc) => {
          const data = doc.data();
          return { id: doc.id, title: data.title || "Tanpa judul", stage: data.stage || "Tidak diketahui", channelId: data.channelId || "" };
        }),
        tasks: taskSnapshot.docs.map((doc) => {
          const data = doc.data();
          return { id: doc.id, prompt: data.prompt || "", status: data.status || "unknown", agentId: data.agentId || "" };
        }),
      };
    },

    async saveDraft({ id, theme, channel, draft, model }) {
      const now = new Date().toISOString();
      const queueNotes = (
        "Dibuat melalui Bot Telegram. Tema: " + theme +
        ". Ayat: " + draft.bibleReference +
        ". Ringkasan: " + draft.draftText.slice(0, 500)
      ).slice(0, 800);
      const batch = db.batch();
      batch.set(tasks.doc(id), {
        id, ownerUid, source: "telegram", type: "daily-faith-devotional",
        status: "pending_approval",
        channelId: channel.id, channelName: channel.name,
        title: draft.title, theme,
        bibleReference: draft.bibleReference,
        draftText: draft.draftText,
        reflection: draft.reflection,
        prayer: draft.prayer,
        seoTitles: draft.seoTitles,
        model, queueId: id,
        createdAt: now, updatedAt: now,
      });
      batch.set(queue.doc(id), {
        id, ownerUid,
        channelId: channel.id,
        title: draft.title.slice(0, 200),
        bibleReference: draft.bibleReference.slice(0, 160),
        durationSeconds: 60,
        notes: queueNotes,
        stage: "Ide",
        guardianStatus: "BELUM DICEK",
        updatedAt: now,
      });
      batch.set(history.doc("telegram_" + id + "_draft"), buildWorkHistoryRecord(
        ownerUid, id, channel, draft.title, theme, draft.draftText, model,
        "Draf Telegram dibuat · Menunggu persetujuan pemilik"
      ));
      await batch.commit();
    },

    async approveTask(taskId) {
      const taskRef = tasks.doc(taskId);
      const queueRef = queue.doc(taskId);
      const historyRef = history.doc("telegram_" + taskId + "_approved");

      return db.runTransaction(async (transaction) => {
        const taskSnapshot = await transaction.get(taskRef);
        if (!taskSnapshot.exists) return { ok: false, reason: "not-found" };
        const task = taskSnapshot.data();
        if (task.ownerUid !== ownerUid) return { ok: false, reason: "not-owner" };
        if (task.status === "approved") return { ok: true, alreadyApproved: true, title: task.title || "" };

        const queueSnapshot = await transaction.get(queueRef);
        const now = new Date().toISOString();
        transaction.update(taskRef, { status: "approved", approvedAt: now, updatedAt: now });
        if (queueSnapshot.exists) {
          transaction.update(queueRef, { stage: "Dalam Produksi", updatedAt: now });
        }
        const channel = CHANNELS.find((item) => item.id === task.channelId) || CHANNELS[0];
        transaction.set(historyRef, buildWorkHistoryRecord(
          ownerUid, taskId, channel, task.title || "Draf Daily Faith",
          task.theme || "",
          "Disetujui melalui Telegram. Status: approved / siap produksi.",
          task.model || "Gemini",
          "Tugas disetujui · Siap produksi"
        ));
        return { ok: true, alreadyApproved: false, title: task.title || "" };
      });
    },
  };
}

async function withTimeout(promise, timeoutMs, fallbackValue = null) {
  let timer;
  try {
    return await Promise.race([
      promise,
      new Promise((resolve) => { timer = setTimeout(() => resolve(fallbackValue), timeoutMs); }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

async function sendTelegramDefault({ token, chatId, text, timeoutMs = 1500 }) {
  const response = await fetch("https://api.telegram.org/bot" + token + "/sendMessage", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      chat_id: chatId,
      text: String(text || "").slice(0, 3900),
      disable_web_page_preview: true,
    }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || result.ok !== true) throw new Error("Telegram sendMessage gagal (HTTP " + response.status + ").");
}

async function generateGeminiDefault({ prompt, env, channelId, json = false, maxOutputTokens = 900 }) {
  const key = readGeminiKey(env, channelId);
  if (!key) throw new Error("GEMINI_API_KEY belum diatur di Environment Variables Netlify.");
  return callGemini(prompt, { ...env, GEMINI_API_KEY: key }, { channelId, json, maxOutputTokens });
}

function helpMessage(syncEnabled) {
  return [
    "🏢 " + SITE_NAME, "",
    "Daftar perintah:",
    "/status — Status AI Cloud, Gemini, dan antrean tugas.",
    "/renungan [tema] — Buat draf Daily Faith + judul SEO ID/EN/ES.",
    "/ide [nama_channel] — Buat 5 ide judul video.",
    "/setujui [id_tugas] — Setujui draf dan pindahkan ke Dalam Produksi.",
    "/bantu — Tampilkan daftar perintah ini.", "",
    syncEnabled ? "Sinkronisasi Firestore: aktif." : "Catatan: sinkronisasi Firestore belum aktif.",
  ].join("\n");
}

function formatStatusMessage(env, persistence, status) {
  const geminiReady = Boolean(
    env.GEMINI_API_KEY || env.GEMINI_API_KEY_DAILY_FAITH ||
    env.GEMINI_API_KEY_STORIES_3D || env.GEMINI_API_KEY_FACTS_MYSTERIES
  );
  const lines = [
    "🏢 " + SITE_NAME + " · STATUS",
    "Mode: 100% AI Cloud",
    "Gemini API: " + (geminiReady ? "Siap (Environment Variable tersedia)" : "Belum diatur"),
    "Firebase Admin: " + (persistence ? "Aktif" : "Belum aktif"),
  ];
  if (persistence && status) {
    lines.push("", "Antrean terbaru:");
    if (status.queue?.length) {
      for (const item of status.queue.slice(0, 4)) lines.push("• [" + item.stage + "] " + item.title);
    } else {
      lines.push("• Belum ada proyek dalam antrean.");
    }
    if (status.tasks?.length) {
      lines.push("", "Tugas agen terbaru:");
      for (const item of status.tasks.slice(0, 3)) lines.push("• " + (item.agentId || "Agen") + " · " + (item.status || "status tidak diketahui"));
    }
  } else {
    lines.push("", "Catatan: sinkronisasi Firestore belum aktif. Antrean tidak dapat dibaca dari dasbor.");
  }
  return lines.join("\n");
}

export function createTelegramWebhookHandler(overrides = {}) {
  const env = overrides.env || process.env;
  const sendTelegram = overrides.sendTelegram || sendTelegramDefault;
  const generateGemini = overrides.generateGemini || generateGeminiDefault;
  const getPersistence = overrides.getPersistence || (async () => {
    try {
      const admin = await getAdminApp(env);
      return admin ? createFirestorePersistence(admin) : null;
    } catch (error) {
      console.warn("Telegram Firestore initialization skipped:", error?.name || "Error");
      return null;
    }
  });

  return async function telegramWebhookHandler(event = {}) {
    try {
      if (String(event.httpMethod || "POST").toUpperCase() !== "POST") return HTTP_OK;
      const token = String(env.TELEGRAM_BOT_TOKEN || "").trim();
      const allowedChatId = String(env.TELEGRAM_ALLOWED_CHAT_ID || "");
      const webhookSecret = String(env.TELEGRAM_WEBHOOK_SECRET || "");
      if (!token || !allowedChatId || !webhookSecret) return HTTP_OK;

      const incomingSecret = String(getHeader(event.headers, "x-telegram-bot-api-secret-token") || "");
      if (!constantTimeMatch(incomingSecret, webhookSecret)) return HTTP_OK;

      let update;
      try { update = JSON.parse(event.body || "{}"); } catch { return HTTP_OK; }
      const message = update?.message;
      if (!message?.chat || message.chat.id === undefined || message.chat.id === null) return HTTP_OK;
      if (String(message.chat.id) !== String(env.TELEGRAM_ALLOWED_CHAT_ID)) return HTTP_OK;

      const text = String(message.text || "").trim();
      if (!text.startsWith("/")) return HTTP_OK;
      const { command, args } = parseCommand(text);
      const chatId = String(message.chat.id);
      const username = clampText(message.from?.username || "", 100);

      // Log every accepted command when Firebase Admin is configured; absence of
      // credentials must not block help, status, ide, or renungan replies.
      // Bound Admin SDK cold-start so lightweight webhook commands still fit
      // Netlify's synchronous function budget when Firebase is enabled.
      const persistence = await withTimeout(
        getPersistence().catch(() => null),
        750,
        null
      );
      if (persistence?.recordCommand) {
        await withTimeout(
          persistence.recordCommand({ command, text, username }).catch(() => null),
          500, null
        );
      }

      const send = async (reply) => {
        try {
          await sendTelegram({ token, chatId, text: String(reply || "").slice(0, 3900), timeoutMs: 1500 });
        } catch (error) {
          console.warn("Telegram reply could not be delivered:", error?.name || "Error");
        }
      };

      if (command === "/start" || command === "/bantu" || command === "/help") {
        await send(helpMessage(Boolean(persistence)));
        return HTTP_OK;
      }

      if (command === "/status") {
        const recent = persistence?.getStatus
          ? await withTimeout(persistence.getStatus().catch(() => null), 1400, null)
          : null;
        await send(formatStatusMessage(env, persistence, recent));
        return HTTP_OK;
      }

      if (command === "/ide") {
        const channel = resolveChannel(args);
        if (!channel) {
          await send("Nama channel belum dikenali.\nGunakan:\n/ide Daily Faith & Inspiration\n/ide Bible Stories 3D\n/ide Bible Facts & Mysteries\n\n" + syncNote(persistence));
          return HTTP_OK;
        }
        try {
          const result = await generateGemini({
            env, channelId: channel.id, maxOutputTokens: 650,
            prompt: [
              "Kamu adalah Creative Director YouTube Shorts untuk channel " + channel.name + ".",
              "Buat tepat 5 ide judul YouTube yang menarik, spesifik, tidak menyesatkan, dan cocok dengan fokus channel.",
              "Balas dalam Bahasa Indonesia, satu judul per baris, bernomor 1 sampai 5.",
              "Jangan menambahkan penjelasan panjang atau klaim yang tidak didukung.",
            ].join("\n"),
          });
          await send("💡 5 IDE VIDEO · " + channel.name + "\n\n" + result.text.slice(0, 2600) + "\n\n" + syncNote(persistence));
        } catch (error) {
          await send("Gagal membuat ide: " + clampText(error?.message || "Kesalahan Gemini.", 260) + "\n\n" + syncNote(persistence));
        }
        return HTTP_OK;
      }

      if (command === "/renungan") {
        const theme = clampText(args || "Pengharapan dan kekuatan saat menghadapi masa sulit", 220);
        try {
          const result = await generateGemini({
            env, channelId: "daily-faith-inspiration", json: true, maxOutputTokens: 1150,
            prompt: [
              "Kamu adalah penulis renungan Kristen Protestan untuk channel Daily Faith & Inspiration.",
              "Buat draf renungan singkat dalam Bahasa Indonesia dengan tema: " + theme + ".",
              "Gunakan satu referensi Alkitab yang relevan. Jangan mengarang kutipan ayat; cukup tulis referensinya dan jelaskan maknanya.",
              "Tuliskan renungan 180–260 kata, satu refleksi praktis, dan doa singkat.",
              "Siapkan 3 judul SEO dengan makna setara dalam Bahasa Indonesia, English, dan Español.",
              'Balas HANYA JSON valid: {"title":"judul Indonesia","bibleReference":"Kitab pasal:ayat","draft":"isi renungan","reflection":"refleksi praktis","prayer":"doa singkat","seoTitles":{"id":"...","en":"...","es":"..."}}',
            ].join("\n"),
          });
          const draft = parseRenunganJson(result.text);
          const taskId = newTaskId();
          let saved = false;
          if (persistence?.saveDraft) {
            saved = await withTimeout(
              persistence.saveDraft({ id: taskId, theme, channel: CHANNELS[0], draft, model: result.model })
                .then(() => true).catch(() => false),
              1500, false
            );
          }
          const preview = [
            "📖 DRAF DAILY FAITH & INSPIRATION",
            "ID Tugas: " + taskId,
            saved ? "Status: menunggu persetujuan" : "Status: draf belum tersinkronisasi ke Firestore",
            "",
            "Judul: " + draft.title,
            "Ayat: " + draft.bibleReference,
            "",
            draft.draftText.slice(0, 1650),
            "",
            "Refleksi: " + draft.reflection.slice(0, 320),
            "Doa: " + draft.prayer.slice(0, 320),
            "",
            "SEO ID: " + draft.seoTitles.id,
            "SEO EN: " + draft.seoTitles.en,
            "SEO ES: " + draft.seoTitles.es,
            "",
            saved ? "Dasbor: draf dan antrean sudah disinkronkan." : "Catatan: sinkronisasi Firestore belum aktif atau gagal.",
            "Setujui dengan: /setujui " + taskId,
          ].join("\n");
          await send(preview);
        } catch (error) {
          await send("Gagal membuat draf renungan: " + clampText(error?.message || "Kesalahan Gemini.", 320) + "\n\n" + syncNote(persistence));
        }
        return HTTP_OK;
      }

      if (command === "/setujui") {
        const taskId = clampText(args.split(/\s+/)[0] || "", 120);
        if (!taskId) {
          await send("Format perintah: /setujui [id_tugas]");
          return HTTP_OK;
        }
        if (!persistence?.approveTask) {
          await send("Persetujuan belum dapat disimpan karena sinkronisasi Firestore belum aktif. Isi FIREBASE_SERVICE_ACCOUNT_JSON dan FIREBASE_OWNER_UID di Netlify.");
          return HTTP_OK;
        }
        const approved = await withTimeout(
          persistence.approveTask(taskId).catch(() => ({ ok: false, reason: "firestore-error" })),
          1500,
          { ok: false, reason: "timeout" }
        );
        if (!approved?.ok) {
          const reason = approved?.reason === "not-found"
            ? "ID tugas tidak ditemukan."
            : "Firestore gagal memperbarui tugas. Periksa konfigurasi service account dan UID pemilik.";
          await send("⚠️ " + reason + "\nID: " + taskId);
        } else if (approved.alreadyApproved) {
          await send("ℹ️ Tugas ini sudah disetujui sebelumnya.\n" + approved.title + "\nID: " + taskId);
        } else {
          await send("✅ TUGAS DISETUJUI\n" + approved.title + "\nStatus: approved / siap produksi\nAntrean dasbor: Dalam Produksi\nID: " + taskId);
        }
        return HTTP_OK;
      }

      await send(helpMessage(Boolean(persistence)));
      return HTTP_OK;
    } catch (error) {
      console.warn("Telegram webhook handled an internal error:", error?.name || "Error");
      return HTTP_OK;
    }
  };
}

export const handler = createTelegramWebhookHandler();
