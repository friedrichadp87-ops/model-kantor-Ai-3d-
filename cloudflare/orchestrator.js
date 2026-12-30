import {
  EMPLOYEES_BY_FLOOR,
  EMPLOYEE_BY_STEP
} from "./employees-roster.js";
import {
  getFirestoreDocument,
  patchFirestoreDocument,
  listFirestoreCollection,
  readPrivateProviderKeys
} from "./orchestrator-firestore.js";
import {
  generateEmployeeOutput,
  generateNarrationAudio
} from "./orchestrator-ai.js";
import { verifyFirebaseIdToken } from "../src/server/firebaseIdToken.ts";
import { runOrchestratorCommunityCron } from "./orchestrator-community.js";

const JOBS = "production_jobs";
const PRESENCE = "orchestrator_employee_status";
const FLOOR_IDS = [1, 2, 3];
const STEP_NAMES = [
  "", "CEO · Rencana Produksi", "Trend Researcher · Riset Topik",
  "Bible Researcher · Riset Alkitab", "Scriptwriter · Penulisan Naskah",
  "Theological Guardian · Audit Teologi", "Pastoral Checker · Audit Pastoral",
  "Storyboard Artist · Storyboard", "Visual Curator · Kurasi Visual",
  "Video Composer · Render Manifest", "Voice Artist · Audio & TTS",
  "Video Editor · SRT & Render", "SEO & Publisher · Metadata & Publikasi",
  "Community / Prayer Manager · Komentar & Doa"
];

const nowIso = () => new Date().toISOString();
const text = (value, max = 600) => typeof value === "string" ? value.trim().slice(0, max) : "";
const employeeAt = (floorId, step) => EMPLOYEE_BY_STEP[floorId]?.[step] || null;

function responseJson(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }
  });
}

function safeError(error) {
  return String(error instanceof Error ? error.message : error || "Unknown error")
    .replace(/AIza[0-9A-Za-z_-]{20,}/g, "[API key redacted]")
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, "Bearer [redacted]")
    .replace(/https:\/\/api\.telegram\.org\/bot[^/]+/gi, "https://api.telegram.org/bot[redacted]")
    .slice(0, 450);
}

function appendTimeline(job, event, detail, employee) {
  const logs = Array.isArray(job.timelineLogs) ? [...job.timelineLogs] : [];
  logs.push({
    at: nowIso(),
    event: String(event).slice(0, 80),
    detail: String(detail || "").slice(0, 800),
    ...(employee ? {
      employeeId: employee.employeeId,
      employeeName: employee.name,
      role: employee.role,
      step: employee.step
    } : {})
  });
  return logs.slice(-120);
}

async function updateJob(env, job, patch, event, detail, employee) {
  const values = {
    ...patch,
    updatedAt: nowIso(),
    timelineLogs: appendTimeline(job, event, detail, employee)
  };
  await patchFirestoreDocument(env, JOBS + "/" + job.jobId, values);
  Object.assign(job, values);
  return job;
}

function completion(employee, revisionCount) {
  return {
    step: employee.step,
    revisionCount: Number(revisionCount || 0),
    employeeId: employee.employeeId,
    employeeName: employee.name,
    completedAt: nowIso()
  };
}

function isCompleted(job, step, revisionCount) {
  return (job.completedSteps || []).some((item) => {
    if (typeof item === "number") return item === step && Number(job.revisionCount || 0) === revisionCount;
    return item && Number(item.step) === step && Number(item.revisionCount || 0) === revisionCount;
  });
}

async function markPresence(env, job, employee, status, note = "") {
  await patchFirestoreDocument(env, PRESENCE + "/floor" + job.floorId + "_" + employee.role, {
    ownerUid: job.ownerUid,
    floorId: job.floorId,
    channelId: job.channelId,
    jobId: job.jobId,
    employeeId: employee.employeeId,
    employeeName: employee.name,
    role: employee.role,
    currentStep: employee.step,
    status,
    note: String(note || "").slice(0, 400),
    updatedAt: nowIso()
  });
}

async function enqueue(env, payload, delaySeconds = 5) {
  if (!env.AGENT_QUEUE || typeof env.AGENT_QUEUE.send !== "function") {
    throw new Error("Binding AGENT_QUEUE belum tersedia pada Worker.");
  }
  const delay = Math.max(0, Math.min(43_200, Math.floor(Number(delaySeconds) || 0)));
  await env.AGENT_QUEUE.send(payload, delay > 0 ? { delaySeconds: delay } : undefined);
}

function parseClock(value, fallback) {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(text(value, 5));
  return match ? Number(match[1]) * 60 + Number(match[2]) : fallback;
}

export function getSundayRestDelaySeconds(env, now = new Date()) {
  if (String(env.ORCHESTRATOR_PAUSE_SUNDAY ?? "true").toLowerCase() === "false") return 0;
  const start = parseClock(env.ORCHESTRATOR_SUNDAY_BREAK_START, 360);
  const end = parseClock(env.ORCHESTRATOR_SUNDAY_BREAK_END, 900);
  if (end <= start) return 0;
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Jakarta",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23"
  }).formatToParts(now);
  const get = (key) => parts.find((part) => part.type === key)?.value || "0";
  const minuteOfDay = Number(get("hour")) * 60 + Number(get("minute"));
  if (get("weekday") !== "Sun" || minuteOfDay < start || minuteOfDay >= end) return 0;
  return Math.max(1, (end - minuteOfDay) * 60 - Number(get("second")));
}

async function sendTelegram(env, message) {
  const token = text(env.TELEGRAM_BOT_TOKEN, 300);
  const chatId = text(env.TELEGRAM_CHAT_ID, 120);
  if (!token || !chatId) return false;
  try {
    const result = await fetch("https://api.telegram.org/bot" + token + "/sendMessage", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        text: String(message).slice(0, 3800),
        disable_web_page_preview: true
      }),
      signal: AbortSignal.timeout(8_000)
    });
    if (!result.ok) return false;
    const payload = await result.json();
    return payload.ok === true;
  } catch {
    return false;
  }
}

function notifyEveryStep(env) {
  return String(env.ORCHESTRATOR_TELEGRAM_NOTIFY_EACH_STEP || "false").toLowerCase() === "true";
}

function summary(job) {
  return [
    "🏢 KANTOR AI 3D",
    "📍 " + (job.channelName || "Lantai " + job.floorId),
    "🆔 " + job.jobId,
    "📌 Status: " + job.status,
    "🔄 Tahap: " + job.currentStep + "/13 — " + (STEP_NAMES[job.currentStep] || "Selesai"),
    "🤖 Aktif: " + (job.activeEmployee?.name || "-"),
    "📝 Topik: " + String(job.topic || "").slice(0, 260)
  ].join("\n");
}

async function createJob(env, uid, floorId, topic, source) {
  const floor = EMPLOYEES_BY_FLOOR[floorId];
  if (!floor) throw new Error("Lantai produksi tidak valid.");
  const timestamp = nowIso();
  const jobId = "job_" + crypto.randomUUID().replace(/-/g, "");
  const job = {
    jobId,
    ownerUid: uid,
    source,
    floorId,
    channelId: floor.channelId,
    channelName: floor.channelName,
    topic: text(topic, 600) || "Susun dan produksi satu konten terbaik sesuai strategi channel.",
    status: "RUNNING",
    currentStep: 1,
    revisionCount: 0,
    maxRevisions: 2,
    revisionNotes: "",
    completedSteps: [],
    aborted: false,
    outputs: {},
    timelineLogs: [{ at: timestamp, event: "JOB_CREATED", detail: "Satu perintah produksi diterima." }],
    activeEmployee: {
      employeeId: floor.employees[0].employeeId,
      name: floor.employees[0].name,
      role: floor.employees[0].role,
      step: 1
    },
    createdAt: timestamp,
    updatedAt: timestamp
  };
  await patchFirestoreDocument(env, JOBS + "/" + jobId, job);
  await enqueue(env, { jobId, floorId, step: 1, revisionCount: 0 }, 0);
  if (notifyEveryStep(env)) {
    await sendTelegram(env, "🚀 Produksi dimulai\n" + summary(job));
  }
  return job;
}

async function getOwnedJob(env, jobId, uid) {
  const id = text(jobId, 160);
  if (!/^job_[A-Za-z0-9_-]{8,140}$/.test(id)) throw new Error("Job ID tidak valid.");
  const job = await getFirestoreDocument(env, JOBS + "/" + id);
  return job && job.ownerUid === uid ? job : null;
}

async function listOwnedJobs(env, uid) {
  const jobs = await listFirestoreCollection(env, JOBS, 200);
  return jobs.filter((job) => job.ownerUid === uid)
    .sort((left, right) => String(right.updatedAt || "").localeCompare(String(left.updatedAt || "")))
    .slice(0, 40);
}

async function authenticate(request) {
  const match = /^Bearer\s+(.+)$/i.exec(request.headers.get("authorization") || "");
  if (!match) return { error: "Autentikasi Firebase diperlukan.", status: 401 };
  try {
    const claims = await verifyFirebaseIdToken(match[1].trim());
    if (claims.firebase?.sign_in_provider !== "google.com") {
      return { error: "Gunakan akun Google pemilik Kantor AI 3D.", status: 403 };
    }
    return { uid: claims.sub };
  } catch {
    return { error: "Token Firebase tidak valid atau kedaluwarsa.", status: 401 };
  }
}

function normalizeHttpsUrl(value) {
  const candidate = text(value, 2048);
  if (!candidate) return "";
  try {
    const url = new URL(candidate);
    return url.protocol === "https:" ? url.toString() : "";
  } catch {
    return "";
  }
}

function makeSrt(job) {
  const script = text(
    job.outputs?.step10?.output?.narrationScript ||
    job.outputs?.step4?.output?.fullScript ||
    job.outputs?.step4?.output?.script,
    20_000
  );
  const words = script.split(/\s+/).filter(Boolean);
  if (!words.length) return "";
  const duration = Math.max(30, Number(job.outputs?.step10?.output?.estimatedDurationSeconds) || 60);
  const count = Math.min(12, Math.max(1, Math.ceil(words.length / 12)));
  const size = Math.ceil(words.length / count);
  const timecode = (seconds) => {
    const ms = Math.max(0, Math.round(seconds * 1000));
    const hh = String(Math.floor(ms / 3_600_000)).padStart(2, "0");
    const mm = String(Math.floor((ms % 3_600_000) / 60_000)).padStart(2, "0");
    const ss = String(Math.floor((ms % 60_000) / 1000)).padStart(2, "0");
    return hh + ":" + mm + ":" + ss + "," + String(ms % 1000).padStart(3, "0");
  };
  const cues = [];
  for (let index = 0; index < count; index += 1) {
    const line = words.slice(index * size, (index + 1) * size).join(" ");
    if (!line) continue;
    cues.push((cues.length + 1) + "\n" +
      timecode(duration * index / count) + " --> " +
      timecode(duration * (index + 1) / count) + "\n" + line);
  }
  return cues.join("\n\n");
}

async function requestRenderAdapter(env, job, manifest, srtText) {
  const endpoint = text(env.RENDER_API_URL, 2048);
  if (!endpoint) return { configured: false };
  const token = text(env.RENDER_API_TOKEN, 2048);
  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: "Bearer " + token } : {}),
      "Idempotency-Key": job.jobId + "-render-r" + Number(job.revisionCount || 0)
    },
    body: JSON.stringify({
      jobId: job.jobId,
      floorId: job.floorId,
      channelId: job.channelId,
      topic: job.topic,
      renderManifest: manifest,
      srtText,
      narration: job.outputs?.step10?.output || null,
      aspectRatio: "9:16"
    }),
    signal: AbortSignal.timeout(20_000)
  });
  if (!response.ok) throw new Error("Render adapter HTTP " + response.status);
  const payload = await response.json().catch(() => ({}));
  return {
    configured: true,
    accepted: true,
    completed: payload.completed === true || Boolean(payload.videoUrl || payload.url),
    renderJobId: text(payload.renderJobId || payload.jobId, 180),
    videoUrl: normalizeHttpsUrl(payload.videoUrl || payload.url)
  };
}

async function requestPublisher(env, job, metadata) {
  const endpoint = text(env.YOUTUBE_PUBLISH_API_URL, 2048);
  if (!endpoint) return { configured: false };
  const videoUrl = normalizeHttpsUrl(job.outputs?.render?.videoUrl);
  if (!videoUrl) return { configured: true, waiting: true };
  const token = text(env.YOUTUBE_PUBLISH_API_TOKEN, 2048);
  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: "Bearer " + token } : {}),
      "Idempotency-Key": job.jobId + "-publish"
    },
    body: JSON.stringify({
      jobId: job.jobId,
      floorId: job.floorId,
      channelId: job.channelId,
      videoUrl,
      metadata,
      privacyStatus: text(env.YOUTUBE_DEFAULT_PRIVACY, 20) || "private"
    }),
    signal: AbortSignal.timeout(30_000)
  });
  if (!response.ok) throw new Error("YouTube publisher adapter HTTP " + response.status);
  const payload = await response.json().catch(() => ({}));
  return {
    configured: true,
    videoId: text(payload.videoId || payload.id, 80),
    videoUrl: normalizeHttpsUrl(payload.videoUrl || payload.url || videoUrl),
    publishedAt: text(payload.publishedAt, 80) || nowIso()
  };
}

async function sendRevision(env, job, employee, envelope) {
  const count = Number(job.revisionCount || 0);
  if (count >= Number(job.maxRevisions || 2)) {
    await updateJob(env, job, {
      status: "NEEDS_HUMAN_REVIEW",
      activeEmployee: null,
      revisionNotes: envelope.handoffNote || "Batas revisi otomatis tercapai."
    }, "HUMAN_REVIEW_REQUIRED", envelope.handoffNote, employee);
    await markPresence(env, job, employee, "needs_human_review", envelope.handoffNote);
    await sendTelegram(env, "⚠️ JOB MEMERLUKAN TINJAUAN MANUSIA\n" + summary(job) + "\n" + envelope.handoffNote.slice(0, 900));
    return;
  }
  const nextCount = count + 1;
  const note = envelope.handoffNote || JSON.stringify(envelope.output).slice(0, 4000);
  await markPresence(env, job, employee, "revision_needed", note);
  await updateJob(env, job, {
    revisionCount: nextCount,
    revisionNotes: note,
    currentStep: 4,
    activeEmployee: {
      employeeId: employeeAt(job.floorId, 4).employeeId,
      name: employeeAt(job.floorId, 4).name,
      role: employeeAt(job.floorId, 4).role,
      step: 4
    },
    status: "RUNNING",
    outputs: {
      ...(job.outputs || {}),
      revisionFeedback: {
        fromStep: employee.step,
        fromEmployee: employee.name,
        revisionCount: nextCount,
        note,
        requestedAt: nowIso()
      }
    }
  }, "REVISION_REQUESTED", "Revisi " + nextCount + "/" + job.maxRevisions + " dikirim ke Scriptwriter: " + note, employee);
  await enqueue(env, { jobId: job.jobId, floorId: job.floorId, step: 4, revisionCount: nextCount }, 5);
  await sendTelegram(env, "🛠 Revisi otomatis " + nextCount + "/" + job.maxRevisions + "\n" + summary(job) + "\n" + note.slice(0, 900));
}

async function recordStep(env, job, employee, result) {
  const completedSteps = [
    ...(Array.isArray(job.completedSteps) ? job.completedSteps : []),
    completion(employee, job.revisionCount)
  ];
  const outputs = {
    ...(job.outputs || {}),
    ["step" + employee.step]: {
      status: result.status,
      output: result.output,
      handoffNote: result.handoffNote,
      provider: result.provider,
      completedAt: nowIso()
    }
  };
  await updateJob(env, job, {
    completedSteps,
    outputs,
    currentStep: employee.step + 1,
    activeEmployee: null,
    status: "RUNNING"
  }, "STEP_APPROVED", employee.name + " menyelesaikan tahap " + employee.step + ".", employee);
}


async function processQueueMessage(env, message) {
  const body = message?.body || {};
  const jobId = text(body.jobId, 160);
  const floorId = Number(body.floorId);
  const step = Number(body.step);
  const revisionCount = Number(body.revisionCount || 0);
  if (!jobId || !FLOOR_IDS.includes(floorId) || !Number.isInteger(step) || step < 1 || step > 12) {
    throw new Error("Payload antrean tidak valid.");
  }

  const job = await getFirestoreDocument(env, JOBS + "/" + jobId);
  if (!job || job.aborted === true || job.status === "PAUSED") return;
  if (["NEEDS_HUMAN_REVIEW", "PUBLISHED", "COMPLETED", "FAILED"].includes(job.status)) return;
  if (Number(job.floorId) !== floorId) throw new Error("floorId pesan tidak cocok dengan job.");
  if (Number(job.currentStep) !== step || Number(job.revisionCount || 0) !== revisionCount) return;
  if (isCompleted(job, step, revisionCount)) return;

  const restDelay = getSundayRestDelaySeconds(env);
  if (restDelay > 0) {
    await updateJob(env, job, {
      status: "WAITING_SCHEDULE",
      activeEmployee: null
    }, "SUNDAY_REST_DELAY", "Jeda istirahat Minggu Asia/Jakarta; job dijadwalkan ulang setelah jendela istirahat.", null);
    await enqueue(env, body, restDelay);
    return;
  }

  const floor = EMPLOYEES_BY_FLOOR[floorId];
  const employee = employeeAt(floorId, step);
  if (!floor || !employee) throw new Error("Registry karyawan untuk tahap ini tidak ditemukan.");
  const storedKeys = await readPrivateProviderKeys(env, job.ownerUid);

  await markPresence(env, job, employee, "working", "Sedang menjalankan tahap " + step + ".");
  await updateJob(env, job, {
    status: "RUNNING",
    currentStep: step,
    activeEmployee: {
      employeeId: employee.employeeId,
      name: employee.name,
      role: employee.role,
      step
    }
  }, "STEP_STARTED", employee.name + " mulai mengerjakan " + STEP_NAMES[step] + ".", employee);

  const result = await generateEmployeeOutput(env, job, employee, floor, storedKeys);

  // Re-read after the provider call: an emergency stop during generation must not enqueue a handoff.
  const latest = await getFirestoreDocument(env, JOBS + "/" + jobId);
  if (!latest || latest.aborted === true || latest.status === "PAUSED") {
    await markPresence(env, job, employee, "paused", "Proses AI selesai setelah pemilik menghentikan estafet; output tidak diteruskan.");
    return;
  }
  if (Number(latest.currentStep) !== step || Number(latest.revisionCount || 0) !== revisionCount) return;
  Object.assign(job, latest);

  if (step === 9) {
    const proposed = result.output.renderManifest;
    const manifest = proposed && typeof proposed === "object" && !Array.isArray(proposed)
      ? proposed
      : result.output;
    const scenes = Array.isArray(manifest.scenes)
      ? manifest.scenes
      : Array.isArray(result.output.scenes) ? result.output.scenes : [];
    if (scenes.length === 0) {
      await updateJob(env, job, {
        status: "WAITING_EXTERNAL",
        activeEmployee: null,
        outputs: {
          ...(job.outputs || {}),
          step9: {
            status: "WAITING_EXTERNAL",
            output: result.output,
            handoffNote: "Video Composer belum mengembalikan array scenes untuk Render Manifest 9:16.",
            provider: result.provider
          }
        }
      }, "RENDER_MANIFEST_INCOMPLETE", "Manifest harus memiliki setidaknya satu adegan sebelum dapat diteruskan.", employee);
      await markPresence(env, job, employee, "waiting_external", "Render Manifest belum memiliki daftar scenes.");
      await sendTelegram(env, "⏸ Render Manifest belum lengkap (scenes kosong).\n" + summary(job));
      return;
    }
    const visuals = Array.isArray(manifest.visuals)
      ? manifest.visuals
      : Array.isArray(manifest.visualAssets)
        ? manifest.visualAssets
        : scenes.map((scene, index) => ({
            sceneNumber: index + 1,
            visual: scene.visual || scene.visualDescription || scene.prompt || ""
          })).filter((item) => item.visual);
    const script = text(
      job.outputs?.step4?.output?.fullScript ||
      job.outputs?.step4?.output?.script ||
      job.outputs?.step4?.output?.narrationScript,
      20_000
    );
    result.output = {
      ...result.output,
      renderManifest: {
        ...manifest,
        aspectRatio: "9:16",
        resolution: manifest.resolution || { width: 1080, height: 1920 },
        scenes,
        visuals,
        audio: manifest.audio || {
          narrationScript: script,
          voiceStatus: "MENUNGGU_VOICE_ARTIST"
        },
        music: manifest.music || {
          direction: "Musik instrumental tanpa vokal; sesuaikan mood dengan gaya channel.",
          status: "ARAHAN_MUSIK"
        }
      }
    };
  }

  if (step === 10) {
    const narrationScript = text(
      result.output.narrationScript || result.output.script,
      20_000
    );
    if (!narrationScript) {
      await updateJob(env, job, {
        status: "WAITING_EXTERNAL",
        activeEmployee: null,
        outputs: {
          ...(job.outputs || {}),
          step10: {
            status: "WAITING_EXTERNAL",
            output: result.output,
            handoffNote: "Voice Artist belum mengembalikan narrationScript atau script yang dapat diubah menjadi TTS.",
            provider: result.provider
          }
        }
      }, "TTS_SCRIPT_MISSING", "Naskah Voice Artist belum tersedia.", employee);
      await markPresence(env, job, employee, "waiting_external", "Naskah TTS belum tersedia.");
      await sendTelegram(env, "⏸ Naskah Voice Artist belum tersedia.\n" + summary(job));
      return;
    }
    const estimatedDurationSeconds = Math.max(
      1,
      Number(result.output.estimatedDurationSeconds) || Math.ceil(narrationScript.split(/\s+/).length / 2.5)
    );
    result.output = { ...result.output, narrationScript, estimatedDurationSeconds };
  }

  if (result.status === "WAITING_EXTERNAL") {
    await updateJob(env, job, {
      status: "WAITING_EXTERNAL",
      activeEmployee: null,
      outputs: {
        ...(job.outputs || {}),
        ["step" + step]: {
          status: result.status,
          output: result.output,
          handoffNote: result.handoffNote,
          provider: result.provider,
          updatedAt: nowIso()
        }
      }
    }, "WAITING_EXTERNAL", result.handoffNote, employee);
    await markPresence(env, job, employee, "waiting_external", result.handoffNote);
    await sendTelegram(env, "⏸ Menunggu layanan eksternal\n" + summary(job) + "\n" + result.handoffNote.slice(0, 900));
    return;
  }

  if ((step === 5 || step === 6) && result.status === "REVISION_NEEDED") {
    await sendRevision(env, job, employee, result);
    return;
  }
  if (result.status === "REVISION_NEEDED") {
    await updateJob(env, job, {
      status: "NEEDS_HUMAN_REVIEW",
      activeEmployee: null,
      outputs: {
        ...(job.outputs || {}),
        ["step" + step]: {
          status: result.status,
          output: result.output,
          handoffNote: result.handoffNote,
          provider: result.provider
        }
      }
    }, "HUMAN_REVIEW_REQUIRED", result.handoffNote, employee);
    await markPresence(env, job, employee, "needs_human_review", result.handoffNote);
    await sendTelegram(env, "⚠️ Tinjauan manusia diperlukan\n" + summary(job) + "\n" + result.handoffNote.slice(0, 900));
    return;
  }

  if (step === 10) {
    try {
      const audio = await generateNarrationAudio(env, job, storedKeys, result.output);
      result.output = { ...result.output, audio };
    } catch (error) {
      result.output = {
        ...result.output,
        audio: {
          status: "STUDIO_TTS_REQUIRED",
          reason: safeError(error)
        }
      };
    }
  }

  if (step === 11) {
    const srtText = text(result.output.srtText, 30_000) || makeSrt(job);
    const renderManifest = result.output.renderManifest || result.output;
    const editorOutput = { ...result.output, srtText, renderManifest };

    let render;
    try {
      render = await requestRenderAdapter(env, job, renderManifest, srtText);
    } catch (error) {
      await updateJob(env, job, {
        status: "WAITING_EXTERNAL",
        currentStep: 11,
        activeEmployee: null,
        outputs: {
          ...(job.outputs || {}),
          step11: {
            status: "WAITING_EXTERNAL",
            output: editorOutput,
            error: safeError(error)
          }
        }
      }, "RENDER_PROVIDER_WAITING", safeError(error), employee);
      await markPresence(env, job, employee, "waiting_external", safeError(error));
      await sendTelegram(env, "⏸ Render eksternal menunggu\n" + summary(job));
      return;
    }

    const completedSteps = [
      ...(job.completedSteps || []),
      completion(employee, revisionCount)
    ];
    const outputPatch = {
      ...(job.outputs || {}),
      step11: {
        status: "APPROVED",
        output: editorOutput,
        provider: result.provider,
        completedAt: nowIso()
      },
      render: render.configured && render.completed && render.videoUrl
        ? {
            status: "COMPLETED",
            videoUrl: render.videoUrl,
            renderJobId: render.renderJobId,
            completedAt: nowIso()
          }
        : {
            status: render.configured ? "PROCESSING" : "READY_FOR_STUDIO_RENDER",
            renderJobId: render.renderJobId || "",
            manifest: renderManifest,
            srtText
          }
    };

    if (render.configured && render.completed && render.videoUrl) {
      await updateJob(env, job, {
        completedSteps,
        outputs: outputPatch,
        currentStep: 12,
        activeEmployee: null,
        status: "RUNNING"
      }, "RENDER_COMPLETED", "Render adapter mengembalikan MP4.", employee);
      await markPresence(env, job, employee, "completed", "MP4 tersedia dari render adapter.");
      await enqueue(env, { jobId, floorId, step: 12, revisionCount }, 5);
      return;
    }

    await updateJob(env, job, {
      completedSteps,
      outputs: outputPatch,
      currentStep: 12,
      activeEmployee: null,
      status: "READY_FOR_STUDIO_RENDER"
    }, render.configured ? "RENDER_ACCEPTED" : "STUDIO_RENDER_REQUIRED",
    "Render manifest 9:16 dan SRT siap; tunggu MP4 lalu panggil resume-after-render.", employee);
    await markPresence(env, job, employee, "waiting_external", "Menunggu hasil render MP4.");
    await sendTelegram(env, "🎬 Siap render di Studio Media\n" + summary(job));
    return;
  }

  await recordStep(env, job, employee, result);
  await markPresence(env, job, employee, "completed", result.handoffNote);

  if (step === 12) {
    let publish;
    try {
      publish = await requestPublisher(env, job, result.output);
    } catch (error) {
      await updateJob(env, job, {
        status: "READY_FOR_YOUTUBE_PUBLISH",
        currentStep: 12,
        activeEmployee: null,
        outputs: { ...(job.outputs || {}), seoMetadata: result.output, publishError: safeError(error) }
      }, "PUBLISH_PROVIDER_WAITING", safeError(error), employee);
      await sendTelegram(env, "📤 Metadata siap; adapter publikasi menunggu\n" + summary(job));
      return;
    }

    if (!publish.configured || publish.waiting || !publish.videoId) {
      await updateJob(env, job, {
        status: "READY_FOR_YOUTUBE_PUBLISH",
        currentStep: 12,
        activeEmployee: null,
        outputs: {
          ...(job.outputs || {}),
          seoMetadata: result.output,
          publish: {
            status: "READY_FOR_YOUTUBE_PUBLISH",
            videoUrl: job.outputs?.render?.videoUrl || ""
          }
        }
      }, "YOUTUBE_PUBLISH_REQUIRED", "Metadata siap; menunggu adapter YouTube atau konfirmasi publikasi manual.", employee);
      await sendTelegram(env, "📤 Metadata siap. Video menunggu publikasi YouTube.\n" + summary(job));
      return;
    }

    await markPublished(env, job, publish.videoId, publish.videoUrl, publish.publishedAt, "PUBLISH_ADAPTER_COMPLETED");
    return;
  }

  if (step < 12) {
    const nextStep = step + 1;
    const next = employeeAt(floorId, nextStep);
    if (next) await markPresence(env, job, next, "queued", "Menunggu tahap " + nextStep + ".");
    await enqueue(env, { jobId, floorId, step: nextStep, revisionCount }, 5);
    if (notifyEveryStep(env)) {
      await sendTelegram(env, "✅ Tahap disetujui\n" + summary(job) + "\n" + employee.name + " menyelesaikan " + STEP_NAMES[step]);
    }
  }
}

async function markPublished(env, job, videoId, videoUrl, publishedAt, eventName) {
  const publisher = employeeAt(job.floorId, 12);
  const completedSteps = [
    ...(job.completedSteps || []),
    ...(!isCompleted(job, 12, Number(job.revisionCount || 0)) && publisher
      ? [completion(publisher, job.revisionCount)] : [])
  ];
  await updateJob(env, job, {
    status: "PUBLISHED",
    currentStep: 13,
    activeEmployee: null,
    publishedVideoId: text(videoId, 80),
    publishedVideoUrl: normalizeHttpsUrl(videoUrl),
    publishedAt: text(publishedAt, 80) || nowIso(),
    completedSteps,
    community: {
      status: "SCHEDULED",
      nextCheckAt: nowIso(),
      processedCommentIds: job.community?.processedCommentIds || [],
      drafts: job.community?.drafts || []
    },
    outputs: {
      ...(job.outputs || {}),
      publish: {
        status: "PUBLISHED",
        videoId: text(videoId, 80),
        videoUrl: normalizeHttpsUrl(videoUrl),
        publishedAt: text(publishedAt, 80) || nowIso()
      }
    }
  }, eventName, "Video terbit; Community / Prayer Manager masuk jadwal pemeriksaan komentar.", publisher);
  await sendTelegram(env, "✅ VIDEO TERBIT\n" + summary(job) + "\nVideo ID: " + text(videoId, 80));
}

export async function processOrchestratorQueue(batch, env) {
  for (const message of batch.messages || []) {
    try {
      await processQueueMessage(env, message);
      message.ack();
    } catch (error) {
      const jobId = text(message.body?.jobId, 160);
      const attempts = Number(message.attempts || 1);
      if (jobId && attempts >= 3) {
        try {
          const job = await getFirestoreDocument(env, JOBS + "/" + jobId);
          if (job && !job.aborted) {
            await patchFirestoreDocument(env, JOBS + "/" + jobId, {
              status: "FAILED",
              activeEmployee: null,
              errorMessage: safeError(error),
              updatedAt: nowIso(),
              timelineLogs: appendTimeline(job, "QUEUE_RETRY_EXHAUSTED", safeError(error))
            });
            await sendTelegram(env, "❌ JOB GAGAL SETELAH RETRY\n" + summary({ ...job, status: "FAILED" }));
          }
        } catch {
          // Queue redelivery and dead-letter policy remain the final recovery path.
        }
      }
      message.retry({ delaySeconds: Math.min(300, 15 * Math.max(1, attempts)) });
    }
  }
}

async function handleStart(request, env, uid) {
  const body = await request.json().catch(() => ({}));
  const choice = body.floorId === "all" ? "all" : Number(body.floorId);
  if (choice !== "all" && !FLOOR_IDS.includes(choice)) {
    return responseJson({ error: "floorId harus 1, 2, 3, atau all." }, 400);
  }
  try {
    const selected = choice === "all" ? FLOOR_IDS : [choice];
    const jobs = [];
    for (const floorId of selected) jobs.push(await createJob(env, uid, floorId, body.topic, "web"));
    return responseJson({
      ok: true,
      jobs: jobs.map((job) => ({
        jobId: job.jobId,
        floorId: job.floorId,
        channelName: job.channelName,
        status: job.status,
        currentStep: job.currentStep
      }))
    }, 202);
  } catch (error) {
    return responseJson({ error: safeError(error) }, 503);
  }
}

async function handleStatus(env, uid) {
  try {
    const jobs = await listOwnedJobs(env, uid);
    return responseJson({
      ok: true,
      jobs: jobs.map((job) => ({
        jobId: job.jobId,
        floorId: job.floorId,
        channelName: job.channelName,
        topic: job.topic,
        status: job.status,
        currentStep: job.currentStep,
        revisionCount: job.revisionCount,
        activeEmployee: job.activeEmployee || null,
        updatedAt: job.updatedAt,
        errorMessage: job.errorMessage || null
      }))
    });
  } catch (error) {
    return responseJson({ error: safeError(error) }, 503);
  }
}

async function handleStop(request, env, uid) {
  const body = await request.json().catch(() => ({}));
  try {
    const job = await getOwnedJob(env, body.jobId, uid);
    if (!job) return responseJson({ error: "Job tidak ditemukan atau bukan milik akun ini." }, 404);
    const active = employeeAt(job.floorId, Number(job.currentStep));
    await updateJob(env, job, {
      aborted: true,
      status: "PAUSED",
      activeEmployee: null
    }, "EMERGENCY_STOP", "Estafet dihentikan oleh pemilik.", active);
    if (active) await markPresence(env, job, active, "paused", "Dihentikan oleh pemilik.");
    await sendTelegram(env, "🛑 ESTAFET DIHENTIKAN\n" + summary(job));
    return responseJson({ ok: true, jobId: job.jobId, status: job.status });
  } catch (error) {
    return responseJson({ error: safeError(error) }, 503);
  }
}

async function resumeOwnedJob(env, job, eventName) {
  const floorId = Number(job.floorId);
  const currentStep = Number(job.currentStep || 1);
  if (!FLOOR_IDS.includes(floorId) || currentStep < 1 || currentStep > 12) return null;

  let step = currentStep;
  let humanApprovedEmployee = null;
  if (job.status === "NEEDS_HUMAN_REVIEW") {
    if (currentStep !== 5 && currentStep !== 6) return null;
    humanApprovedEmployee = employeeAt(floorId, currentStep);
    step = currentStep + 1;
  }

  const nextEmployee = employeeAt(floorId, step);
  if (!nextEmployee) return null;
  const patch = {
    aborted: false,
    status: "RUNNING",
    currentStep: step,
    activeEmployee: {
      employeeId: nextEmployee.employeeId,
      name: nextEmployee.name,
      role: nextEmployee.role,
      step
    }
  };

  if (humanApprovedEmployee) {
    patch.completedSteps = [
      ...(Array.isArray(job.completedSteps) ? job.completedSteps : []),
      { ...completion(humanApprovedEmployee, job.revisionCount), humanApproved: true, approvedAt: nowIso() }
    ];
    patch.outputs = {
      ...(job.outputs || {}),
      ["step" + currentStep]: {
        ...(job.outputs?.["step" + currentStep] || {}),
        status: "APPROVED_BY_OWNER",
        humanApproved: true,
        approvedAt: nowIso()
      },
      humanReview: {
        status: "APPROVED_BY_OWNER",
        approvedStep: currentStep,
        employeeName: humanApprovedEmployee.name,
        approvedAt: nowIso(),
        note: "Pemilik secara eksplisit menyetujui hasil tinjauan dan melanjutkan estafet."
      }
    };
  }

  await updateJob(
    env, job, patch, eventName,
    humanApprovedEmployee
      ? "Pemilik menyetujui tinjauan manusia pada Step " + currentStep + " dan melanjutkan ke Step " + step + "."
      : "Pemilik melanjutkan job pada tahap " + step + ".",
    humanApprovedEmployee
  );
  await markPresence(env, job, nextEmployee, "queued", "Menunggu tahap " + step + ".");
  await enqueue(env, { jobId: job.jobId, floorId, step, revisionCount: Number(job.revisionCount || 0) }, 0);
  return { step, humanApprovedEmployee };
}

async function handleResume(request, env, uid) {
  const body = await request.json().catch(() => ({}));
  try {
    const job = await getOwnedJob(env, body.jobId, uid);
    if (!job) return responseJson({ error: "Job tidak ditemukan atau bukan milik akun ini." }, 404);
    if (job.status === "READY_FOR_STUDIO_RENDER") {
      return responseJson({ error: "Render belum selesai. Kirim videoUrl ke /api/orchestrator/resume-after-render." }, 409);
    }
    if (job.status === "READY_FOR_YOUTUBE_PUBLISH") {
      return responseJson({ error: "Step SEO selesai. Setelah video diterbitkan manual, panggil resume-after-render dengan videoUrl dan publishedVideoId." }, 409);
    }
    if (["PUBLISHED", "COMPLETED", "FAILED"].includes(job.status)) {
      return responseJson({ error: "Job sudah selesai atau gagal." }, 409);
    }
    const plan = await resumeOwnedJob(env, job, "OWNER_RESUME");
    if (!plan) return responseJson({ error: "Tahap job tidak dapat dilanjutkan. Tinjauan manusia hanya dapat disetujui pada Step 5 atau 6." }, 409);
    return responseJson({ ok: true, jobId: job.jobId, currentStep: plan.step, humanReviewApproved: Boolean(plan.humanApprovedEmployee) });
  } catch (error) {
    return responseJson({ error: safeError(error) }, 503);
  }
}

async function handleResumeAfterRender(request, env, uid) {
  const body = await request.json().catch(() => ({}));
  try {
    const job = await getOwnedJob(env, body.jobId, uid);
    if (!job) return responseJson({ error: "Job tidak ditemukan atau bukan milik akun ini." }, 404);
    if (job.status === "PAUSED" || job.aborted === true) {
      return responseJson({ error: "Job sedang dihentikan; gunakan resume terlebih dahulu." }, 409);
    }
    const videoUrl = normalizeHttpsUrl(body.videoUrl || body.renderUrl || job.outputs?.render?.videoUrl);
    if (!videoUrl) return responseJson({ error: "videoUrl HTTPS wajib diisi setelah MP4 tersedia." }, 400);
    if (body.publishedVideoId) {
      await markPublished(env, job, body.publishedVideoId, videoUrl, body.publishedAt, "STUDIO_RENDER_AND_PUBLISH_CONFIRMED");
      return responseJson({ ok: true, jobId: job.jobId, status: "PUBLISHED", currentStep: 13 });
    }
    if (job.status === "READY_FOR_YOUTUBE_PUBLISH") {
      return responseJson({ error: "Video sudah selesai dirender. Sertakan publishedVideoId setelah upload YouTube berhasil." }, 409);
    }
    await updateJob(env, job, {
      status: "RUNNING",
      currentStep: 12,
      activeEmployee: employeeAt(job.floorId, 12),
      aborted: false,
      outputs: {
        ...(job.outputs || {}),
        render: {
          ...(job.outputs?.render || {}),
          status: "COMPLETED",
          videoUrl,
          completedAt: nowIso()
        }
      }
    }, "RENDER_COMPLETED", "Studio Media mengembalikan MP4; lanjut ke SEO & Publisher.", null);
    await enqueue(env, {
      jobId: job.jobId,
      floorId: job.floorId,
      step: 12,
      revisionCount: Number(job.revisionCount || 0)
    }, 0);
    return responseJson({ ok: true, jobId: job.jobId, status: "RUNNING", currentStep: 12 });
  } catch (error) {
    return responseJson({ error: safeError(error) }, 503);
  }
}



async function handleTelegramWebhook(request, env) {
  const expected = text(env.TELEGRAM_WEBHOOK_SECRET, 256);
  const supplied = text(request.headers.get("x-telegram-bot-api-secret-token"), 256);
  if (!expected || supplied !== expected) return responseJson({ error: "Webhook secret tidak valid." }, 401);

  const allowedChat = text(env.TELEGRAM_CHAT_ID, 120);
  const ownerUid = text(env.ORCHESTRATOR_OWNER_UID, 128);
  if (!allowedChat || !ownerUid) {
    return responseJson({ error: "TELEGRAM_CHAT_ID dan ORCHESTRATOR_OWNER_UID wajib dikonfigurasi." }, 503);
  }

  const update = await request.json().catch(() => ({}));
  const message = update.message || update.edited_message;
  if (!message || String(message.chat?.id ?? "") !== allowedChat) return responseJson({ ok: true });
  const command = text(message.text, 1000);
  if (!command.startsWith("/")) return responseJson({ ok: true });

  const updateId = Number(update.update_id);
  if (Number.isInteger(updateId) && updateId > 0) {
    const seen = await getFirestoreDocument(env, "orchestrator_telegram_updates/" + updateId).catch(() => null);
    if (seen) return responseJson({ ok: true, duplicate: true });
  }

  try {
    const start = /^\/produksi(?:@\w+)?\s+(lantai1|lantai2|lantai3|semua|l1|l2|l3)(?:\s+([\s\S]+))?$/i.exec(command);
    if (start) {
      const token = start[1].toLowerCase();
      const choice = token === "semua" ? "all" : Number(token.replace("lantai", "").replace("l", ""));
      const selected = choice === "all" ? FLOOR_IDS : [choice];
      const jobs = [];
      for (const floorId of selected) {
        jobs.push(await createJob(env, ownerUid, floorId, start[2], "telegram"));
      }
      await sendTelegram(env, "🚀 Perintah diterima. " + jobs.length + " job dibuat.\n\n" + jobs.map(summary).join("\n\n"));
    } else if (/^\/status(?:@\w+)?$/i.test(command)) {
      const activeStatuses = [
        "RUNNING", "WAITING_SCHEDULE", "WAITING_EXTERNAL",
        "READY_FOR_STUDIO_RENDER", "READY_FOR_YOUTUBE_PUBLISH",
        "PAUSED", "NEEDS_HUMAN_REVIEW"
      ];
      const jobs = (await listOwnedJobs(env, ownerUid))
        .filter((job) => activeStatuses.includes(job.status));
      await sendTelegram(env, jobs.length
        ? "📊 STATUS PRODUKSI\n\n" + jobs.slice(0, 12).map(summary).join("\n\n")
        : "Tidak ada job aktif saat ini.");
    } else {
      const stop = /^\/stop(?:@\w+)?\s+(job_[A-Za-z0-9_-]+)$/i.exec(command);
      const resume = /^\/resume(?:@\w+)?\s+(job_[A-Za-z0-9_-]+)$/i.exec(command);
      if (stop) {
        const job = await getOwnedJob(env, stop[1], ownerUid);
        if (!job) {
          await sendTelegram(env, "Job tidak ditemukan.");
        } else {
          const active = employeeAt(job.floorId, Number(job.currentStep));
          await updateJob(env, job, {
            aborted: true,
            status: "PAUSED",
            activeEmployee: null
          }, "TELEGRAM_STOP", "Dihentikan melalui Telegram.", active);
          if (active) await markPresence(env, job, active, "paused", "Dihentikan melalui Telegram.");
          await sendTelegram(env, "🛑 Job dihentikan.\n" + summary(job));
        }
      } else if (resume) {
        const job = await getOwnedJob(env, resume[1], ownerUid);
        if (!job) {
          await sendTelegram(env, "Job tidak ditemukan.");
        } else if (job.status === "READY_FOR_STUDIO_RENDER") {
          await sendTelegram(env, "Render belum selesai. Setelah MP4 tersedia, aplikasi Studio Media perlu memanggil /api/orchestrator/resume-after-render.");
        } else if (["PUBLISHED", "COMPLETED", "FAILED"].includes(job.status)) {
          await sendTelegram(env, "Job sudah selesai atau gagal dan tidak dapat dilanjutkan.");
        } else {
          const plan = await resumeOwnedJob(env, job, "TELEGRAM_RESUME");
          if (!plan) {
            await sendTelegram(env, "Tahap job tidak dapat dilanjutkan. Untuk job tinjauan manusia, /resume menyetujui hasil Step 5 atau 6 setelah pemeriksaan pemilik.");
          } else {
            await sendTelegram(env, (plan.humanApprovedEmployee ? "Tinjauan manusia disetujui; " : "Job dilanjutkan; ") + "Step " + plan.step + "\n" + summary(job));
          }
        }
      } else {
        await sendTelegram(env, [
          "Perintah Kantor AI 3D:",
          "/produksi lantai1 [topik]",
          "/produksi lantai2 [topik]",
          "/produksi lantai3 [topik]",
          "/produksi semua [topik]",
          "/status",
          "/stop <jobId>",
          "/resume <jobId>"
        ].join("\n"));
      }
    }

    if (Number.isInteger(updateId) && updateId > 0) {
      await patchFirestoreDocument(env, "orchestrator_telegram_updates/" + updateId, {
        updateId,
        processedAt: nowIso()
      });
    }
  } catch (error) {
    await sendTelegram(env, "Gagal menjalankan perintah: " + safeError(error));
  }
  return responseJson({ ok: true });
}

export async function handleOrchestratorRequest(request, env) {
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method.toUpperCase();

  if (path === "/api/orchestrator/telegram" && method === "POST") {
    return handleTelegramWebhook(request, env);
  }

  const auth = await authenticate(request);
  if (auth.error) return responseJson({ error: auth.error }, auth.status);

  if (path === "/api/orchestrator/start" && method === "POST") {
    return handleStart(request, env, auth.uid);
  }
  if (path === "/api/orchestrator/status" && (method === "GET" || method === "POST")) {
    return handleStatus(env, auth.uid);
  }
  if (path === "/api/orchestrator/stop" && method === "POST") {
    return handleStop(request, env, auth.uid);
  }
  if (path === "/api/orchestrator/resume" && method === "POST") {
    return handleResume(request, env, auth.uid);
  }
  if (path === "/api/orchestrator/resume-after-render" && method === "POST") {
    return handleResumeAfterRender(request, env, auth.uid);
  }
  return responseJson({ error: "Endpoint orchestrator tidak ditemukan." }, 404);
}

export async function processOrchestratorCron(event, env) {
  try {
    await runOrchestratorCommunityCron(event, env);
  } catch {
    // Cron failures are isolated; each published job records its own retry status.
  }
}
