function safeError(error) {
  return String(error instanceof Error ? error.message : error || "Unknown error")
    .replace(/AIza[0-9A-Za-z_-]{20,}/g, "[API key redacted]")
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, "Bearer [redacted]")
    .slice(0, 400);
}

function firstKey(...values) {
  return values.find((value) =>
    typeof value === "string" && value.trim().length >= 8 && value.trim().length <= 4096
  )?.trim();
}

export function resolveOrchestratorKeys(env, stored, floorId) {
  const suffix = floorId === 1 ? "DAILY_FAITH" : floorId === 2 ? "STORIES_3D" : "FACTS_MYSTERIES";
  return {
    gemini: firstKey(
      env["GEMINI_API_KEY_" + suffix],
      stored["GEMINI_API_KEY_" + suffix],
      env.GEMINI_API_KEY,
      stored.GEMINI_API_KEY
    ),
    openrouter: firstKey(env.OPENROUTER_API_KEY, stored.OPENROUTER_API_KEY),
    groq: firstKey(env.GROQ_API_KEY, stored.GROQ_API_KEY),
    elevenlabs: firstKey(
      env["ELEVENLABS_API_KEY_" + suffix],
      stored["ELEVENLABS_API_KEY_" + suffix],
      env.ELEVENLABS_API_KEY,
      stored.ELEVENLABS_API_KEY
    )
  };
}

export function strictJsonEnvelope(raw) {
  let source = String(raw || "").trim();
  const fenced = /^\u0060\u0060\u0060(?:json)?\s*([\s\S]*?)\s*\u0060\u0060\u0060$/i.exec(source);
  if (fenced) source = fenced[1].trim();
  let parsed;
  try {
    parsed = JSON.parse(source);
  } catch {
    throw new Error("Provider harus mengembalikan satu dokumen JSON valid tanpa teks tambahan.");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Envelope agen harus berupa object JSON.");
  }
  const keys = Object.keys(parsed).sort();
  if (keys.length !== 3 || keys[0] !== "handoffNote" || keys[1] !== "output" || keys[2] !== "status") {
    throw new Error("Envelope agen hanya boleh memiliki status, output, dan handoffNote.");
  }
  if (!["APPROVED", "REVISION_NEEDED", "WAITING_EXTERNAL"].includes(parsed.status)) {
    throw new Error("status output agen tidak sesuai kontrak.");
  }
  if (!parsed.output || typeof parsed.output !== "object" || Array.isArray(parsed.output)) {
    throw new Error("output agen harus berupa object JSON.");
  }
  if (typeof parsed.handoffNote !== "string") {
    throw new Error("handoffNote wajib berupa string.");
  }
  return { status: parsed.status, output: parsed.output, handoffNote: parsed.handoffNote.slice(0, 1400) };
}

function buildPrompts(job, employee, floor, outputHistory) {
  const prior = JSON.stringify(outputHistory || {}).slice(0, 38_000);
  const systemPrompt = [
    employee.systemPrompt,
    "GAYA CHANNEL: " + JSON.stringify(floor.channelStyle),
    "CHANNEL: " + floor.channelName + " — Lantai " + job.floorId + ".",
    "KONTRAK OUTPUT MUTLAK: kembalikan hanya satu JSON valid tanpa Markdown dengan struktur persis {\"status\":\"APPROVED\"|\"REVISION_NEEDED\"|\"WAITING_EXTERNAL\",\"output\":{...},\"handoffNote\":\"...\"}.",
    "Jangan menulis teks di luar JSON. Jangan mengarang fakta, URL, lisensi aset, hasil render, upload, komentar, atau kutipan Alkitab verbatim.",
    "Jika Master Alkitab TB tidak tersedia pada input, tandai kutipan ayat verbatim sebagai perlu verifikasi dan jangan mengklaim kutipan berasal dari TB."
  ].join("\n\n");
  const userPrompt = [
    "JOB ID: " + job.jobId,
    "TOPIK / PERINTAH PEMILIK: " + job.topic,
    "TAHAP: " + employee.step + "/13 — " + employee.role,
    "KARYAWAN: " + employee.name + " (" + employee.role + ")",
    "SIKLUS REVISI: " + Number(job.revisionCount || 0),
    "HASIL TAHAP SEBELUMNYA (JSON): " + prior,
    "CATATAN REVISI WAJIB: " + String(job.revisionNotes || "").slice(0, 5000),
    "Buat deliverable konkret untuk karyawan berikutnya. Tandai informasi yang belum dapat diverifikasi."
  ].join("\n\n");
  return { systemPrompt, userPrompt };
}

async function requestGemini(key, systemPrompt, userPrompt, env) {
  const model = String(env.GEMINI_ORCHESTRATOR_MODEL || "gemini-2.5-flash").trim();
  const url = "https://generativelanguage.googleapis.com/v1beta/models/" +
    encodeURIComponent(model) + ":generateContent?key=" + encodeURIComponent(key);
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: systemPrompt }] },
      contents: [{ role: "user", parts: [{ text: userPrompt }] }],
      generationConfig: {
        responseMimeType: "application/json",
        temperature: 0.4,
        maxOutputTokens: 8192
      }
    }),
    signal: AbortSignal.timeout(65_000)
  });
  if (!response.ok) throw new Error("Gemini HTTP " + response.status);
  const payload = await response.json();
  const content = (payload.candidates?.[0]?.content?.parts || [])
    .map((part) => String(part.text || "")).join("\n").trim();
  if (!content) throw new Error("Gemini tidak mengembalikan konten.");
  return content;
}

async function requestCompatible(url, key, model, systemPrompt, userPrompt, referer) {
  const response = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: "Bearer " + key,
      "Content-Type": "application/json",
      ...(referer ? { "HTTP-Referer": referer, "X-Title": "Kantor AI 3D" } : {})
    },
    body: JSON.stringify({
      model,
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt }
      ],
      response_format: { type: "json_object" },
      temperature: 0.4,
      max_tokens: 8192
    }),
    signal: AbortSignal.timeout(65_000)
  });
  if (!response.ok) throw new Error("Provider kompatibel HTTP " + response.status);
  const payload = await response.json();
  const content = payload.choices?.[0]?.message?.content;
  const result = typeof content === "string" ? content.trim() :
    Array.isArray(content) ? content.map((part) => part?.text || "").join("\n").trim() : "";
  if (!result) throw new Error("Provider AI tidak mengembalikan konten.");
  return result;
}

export async function generateEmployeeOutput(env, job, employee, floor, storedKeys) {
  const keys = resolveOrchestratorKeys(env, storedKeys, job.floorId);
  const prompts = buildPrompts(job, employee, floor, job.outputs || {});
  const providers = [
    keys.gemini ? {
      name: "Gemini",
      run: () => requestGemini(keys.gemini, prompts.systemPrompt, prompts.userPrompt, env)
    } : null,
    keys.openrouter ? {
      name: "OpenRouter",
      run: () => requestCompatible(
        "https://openrouter.ai/api/v1/chat/completions",
        keys.openrouter,
        String(env.OPENROUTER_MODEL || "openai/gpt-4o-mini"),
        prompts.systemPrompt,
        prompts.userPrompt,
        env.APP_URL
      )
    } : null,
    keys.groq ? {
      name: "Groq",
      run: () => requestCompatible(
        "https://api.groq.com/openai/v1/chat/completions",
        keys.groq,
        String(env.GROQ_MODEL || "llama-3.3-70b-versatile"),
        prompts.systemPrompt,
        prompts.userPrompt
      )
    } : null
  ].filter(Boolean);

  if (!providers.length) {
    throw new Error("API key Gemini, OpenRouter, atau Groq belum tersedia pada Worker Secrets atau Firestore pribadi pemilik.");
  }

  const failures = [];
  for (const provider of providers) {
    try {
      return { ...strictJsonEnvelope(await provider.run()), provider: provider.name };
    } catch (error) {
      failures.push(provider.name + ": " + safeError(error));
    }
  }
  throw new Error("Semua provider AI gagal: " + failures.join(" | "));
}

export async function generateNarrationAudio(env, job, storedKeys, output) {
  const keys = resolveOrchestratorKeys(env, storedKeys, job.floorId);
  const script = String(output?.narrationScript || output?.script || "").trim().slice(0, 20_000);
  const estimatedDurationSeconds = Number(output?.estimatedDurationSeconds) ||
    Math.ceil(script.split(/\s+/).length / 2.5);
  if (!script) {
    return { status: "STUDIO_TTS_REQUIRED", reason: "Naskah narasi belum tersedia." };
  }
  if (!keys.elevenlabs) {
    return {
      status: "READY_FOR_STUDIO_TTS",
      estimatedDurationSeconds,
      note: "Naskah dan durasi TTS siap; ElevenLabs key belum disetel."
    };
  }

  const storageUrl = String(env.AUDIO_STORAGE_ENDPOINT || "").trim();
  if (!storageUrl) {
    return {
      status: "READY_FOR_STUDIO_TTS",
      estimatedDurationSeconds,
      note: "Naskah TTS siap; set AUDIO_STORAGE_ENDPOINT agar MP3 tersimpan dan dapat dipakai saat render."
    };
  }
  if (!/^https:\/\//i.test(storageUrl)) {
    throw new Error("AUDIO_STORAGE_ENDPOINT harus menggunakan HTTPS.");
  }

  const voiceId = job.floorId === 1 ? "ErXwobaYiN019PkySvjV" :
    job.floorId === 2 ? "EXAVITQu4vr4xnSDxMaL" : "pNInz6obpgDQGcFmaJgB";
  const response = await fetch("https://api.elevenlabs.io/v1/text-to-speech/" + voiceId, {
    method: "POST",
    headers: {
      "xi-api-key": keys.elevenlabs,
      "Content-Type": "application/json",
      Accept: "audio/mpeg"
    },
    body: JSON.stringify({
      text: script,
      model_id: String(env.ELEVENLABS_MODEL_ID || "eleven_multilingual_v2"),
      voice_settings: { stability: 0.58, similarity_boost: 0.76 }
    }),
    signal: AbortSignal.timeout(65_000)
  });
  if (!response.ok) throw new Error("ElevenLabs TTS HTTP " + response.status);

  const audioBytes = new Uint8Array(await response.arrayBuffer());
  const storageToken = String(env.AUDIO_STORAGE_TOKEN || "").trim();
  const upload = await fetch(storageUrl, {
    method: "POST",
    headers: {
      "Content-Type": "audio/mpeg",
      "X-File-Name": job.jobId + "-narration.mp3",
      ...(storageToken ? { Authorization: "Bearer " + storageToken } : {})
    },
    body: audioBytes,
    signal: AbortSignal.timeout(45_000)
  });
  if (!upload.ok) throw new Error("Audio storage adapter HTTP " + upload.status);
  const stored = await upload.json().catch(() => ({}));
  const audioUrl = String(stored.audioUrl || stored.url || "").trim();
  return {
    status: "AUDIO_STORED",
    audioUrl: /^https:\/\//i.test(audioUrl) ? audioUrl : "",
    mimeType: "audio/mpeg",
    estimatedDurationSeconds
  };
}
