import {
  getFirestoreDocument,
  patchFirestoreDocument,
  listFirestoreCollection,
  readPrivateProviderKeys
} from "./orchestrator-firestore.js";
import { generateEmployeeOutput } from "./orchestrator-ai.js";
import { EMPLOYEES_BY_FLOOR } from "./employees-roster.js";

const JOBS = "production_jobs";
const PRESENCE = "orchestrator_employee_status";
const nowIso = () => new Date().toISOString();
const text = (value, max = 800) => typeof value === "string" ? value.trim().slice(0, max) : "";

function safeError(error) {
  return String(error instanceof Error ? error.message : error || "Unknown error")
    .replace(/AIza[0-9A-Za-z_-]{20,}/g, "[API key redacted]")
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, "Bearer [redacted]")
    .slice(0, 400);
}

async function notify(env, message) {
  const token = text(env.TELEGRAM_BOT_TOKEN, 300);
  const chatId = text(env.TELEGRAM_CHAT_ID, 120);
  if (!token || !chatId) return false;
  try {
    const response = await fetch("https://api.telegram.org/bot" + token + "/sendMessage", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, text: String(message).slice(0, 3800), disable_web_page_preview: true }),
      signal: AbortSignal.timeout(8_000)
    });
    return response.ok && (await response.json()).ok === true;
  } catch {
    return false;
  }
}

async function setCommunityPresence(env, job, employee, status, note) {
  await patchFirestoreDocument(env, PRESENCE + "/floor" + job.floorId + "_" + employee.role, {
    ownerUid: job.ownerUid,
    floorId: job.floorId,
    channelId: job.channelId,
    jobId: job.jobId,
    employeeId: employee.employeeId,
    employeeName: employee.name,
    role: employee.role,
    currentStep: 13,
    status,
    note: text(note, 400),
    updatedAt: nowIso()
  });
}

async function getNewComments(env, videoId) {
  const adapter = text(env.YOUTUBE_COMMENTS_API_URL, 2048);
  if (adapter) {
    const token = text(env.YOUTUBE_COMMENTS_API_TOKEN, 2048);
    const response = await fetch(adapter, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: "Bearer " + token } : {})
      },
      body: JSON.stringify({ videoId, maxResults: 50, order: "time" }),
      signal: AbortSignal.timeout(20_000)
    });
    if (!response.ok) throw new Error("YouTube comments adapter HTTP " + response.status);
    const payload = await response.json();
    return Array.isArray(payload.comments) ? payload.comments : [];
  }

  const accessToken = text(env.YOUTUBE_ACCESS_TOKEN, 4096);
  if (!accessToken) throw new Error("YOUTUBE_COMMENTS_API_URL atau YOUTUBE_ACCESS_TOKEN belum dikonfigurasi.");
  const url = new URL("https://www.googleapis.com/youtube/v3/commentThreads");
  url.searchParams.set("part", "snippet");
  url.searchParams.set("videoId", videoId);
  url.searchParams.set("maxResults", "50");
  url.searchParams.set("order", "time");
  const response = await fetch(url, {
    headers: { Authorization: "Bearer " + accessToken },
    signal: AbortSignal.timeout(20_000)
  });
  if (!response.ok) throw new Error("YouTube Data API comments HTTP " + response.status);
  const payload = await response.json();
  return (payload.items || []).map((item) => ({
    commentId: item.id,
    author: item.snippet?.topLevelComment?.snippet?.authorDisplayName || "Penonton",
    text: item.snippet?.topLevelComment?.snippet?.textDisplay || "",
    publishedAt: item.snippet?.topLevelComment?.snippet?.publishedAt || ""
  })).filter((comment) => comment.commentId && comment.text);
}

async function processOneCommunityJob(env, job) {
  const videoId = text(job.publishedVideoId || job.outputs?.publish?.videoId, 100);
  const floor = EMPLOYEES_BY_FLOOR[job.floorId];
  const employee = floor?.employees?.[12];
  if (!videoId || !employee) return;

  const community = job.community || {};
  const processed = new Set(Array.isArray(community.processedCommentIds) ? community.processedCommentIds : []);
  await setCommunityPresence(env, job, employee, "working", "Mengecek komentar video yang sudah terbit.");

  let comments;
  try {
    comments = await getNewComments(env, videoId);
  } catch (error) {
    await patchFirestoreDocument(env, JOBS + "/" + job.jobId, {
      community: {
        ...community,
        status: "WAITING_EXTERNAL",
        lastError: safeError(error),
        nextCheckAt: new Date(Date.now() + 30 * 60_000).toISOString(),
        updatedAt: nowIso()
      },
      updatedAt: nowIso()
    });
    await setCommunityPresence(env, job, employee, "waiting_external", safeError(error));
    return;
  }

  const fresh = comments.filter((comment) =>
    comment.commentId && !processed.has(String(comment.commentId))
  ).slice(0, 25);
  const nextCheckAt = new Date(Date.now() + 15 * 60_000).toISOString();

  if (!fresh.length) {
    await patchFirestoreDocument(env, JOBS + "/" + job.jobId, {
      community: {
        ...community,
        status: "MONITORING",
        lastCheckedAt: nowIso(),
        nextCheckAt,
        processedCommentIds: [...processed].slice(-500),
        updatedAt: nowIso()
      },
      updatedAt: nowIso()
    });
    await setCommunityPresence(env, job, employee, "ready", "Tidak ada komentar baru.");
    return;
  }

  try {
    const storedKeys = await readPrivateProviderKeys(env, job.ownerUid);
    const communityJob = {
      ...job,
      topic: "Buat draf balasan untuk komentar video yang telah terbit. Jangan memposting komentar otomatis. Topik: " + job.topic,
      outputs: {
        ...(job.outputs || {}),
        communityCommentsForDrafting: fresh.map((comment) => ({
          commentId: text(comment.commentId, 160),
          author: text(comment.author, 100),
          text: text(comment.text, 1200),
          publishedAt: text(comment.publishedAt, 80)
        }))
      }
    };
    const generated = await generateEmployeeOutput(env, communityJob, employee, floor, storedKeys);
    if (generated.status !== "APPROVED") {
      throw new Error("Community Manager tidak menyetujui draf komentar; diperlukan tinjauan manusia.");
    }
    const drafts = Array.isArray(generated.output.drafts)
      ? generated.output.drafts.slice(0, 25)
      : [];
    const nextIds = [...processed, ...fresh.map((comment) => String(comment.commentId))].slice(-500);
    await patchFirestoreDocument(env, JOBS + "/" + job.jobId, {
      community: {
        ...community,
        status: "DRAFTS_READY",
        lastCheckedAt: nowIso(),
        nextCheckAt,
        processedCommentIds: nextIds,
        drafts: [
          ...(Array.isArray(community.drafts) ? community.drafts : []),
          ...drafts.map((draft) => ({
            ...draft,
            status: "DRAFT_ONLY",
            createdAt: nowIso()
          }))
        ].slice(-200),
        provider: generated.provider,
        updatedAt: nowIso()
      },
      updatedAt: nowIso()
    });
    await setCommunityPresence(env, job, employee, "completed", drafts.length + " draf balasan dibuat; tidak ada balasan yang diposting otomatis.");
    if (drafts.length) {
      await notify(env, "💬 Draf komunitas & doa siap ditinjau (" + drafts.length + ")\n" +
        job.channelName + "\nJob: " + job.jobId);
    }
  } catch (error) {
    await patchFirestoreDocument(env, JOBS + "/" + job.jobId, {
      community: {
        ...community,
        status: "WAITING_EXTERNAL",
        lastError: safeError(error),
        nextCheckAt: new Date(Date.now() + 30 * 60_000).toISOString(),
        updatedAt: nowIso()
      },
      updatedAt: nowIso()
    });
    await setCommunityPresence(env, job, employee, "error", safeError(error));
  }
}

export async function runOrchestratorCommunityCron(event, env) {
  const jobs = await listFirestoreCollection(env, JOBS, 500);
  const due = jobs.filter((job) => {
    if (job.status !== "PUBLISHED" || !job.publishedVideoId) return false;
    const dueAt = Date.parse(job.community?.nextCheckAt || "");
    return !Number.isFinite(dueAt) || dueAt <= Date.now();
  });
  for (const job of due.slice(0, 20)) {
    try {
      await processOneCommunityJob(env, job);
    } catch {
      // Isolate scheduled jobs so one unavailable channel does not block the others.
    }
  }
}
