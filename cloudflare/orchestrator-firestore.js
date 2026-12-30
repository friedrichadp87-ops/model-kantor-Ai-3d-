const TOKEN_CACHE = new Map();
const DEFAULT_PROJECT_ID = "kantor-ai-3d-8ba51";

function base64Url(input) {
  const bytes = input instanceof Uint8Array ? input : new TextEncoder().encode(String(input));
  let binary = "";
  for (let index = 0; index < bytes.length; index += 1) binary += String.fromCharCode(bytes[index]);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function decodeBase64(input) {
  const binary = atob(input);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

function encodeValue(value) {
  if (value === null || value === undefined) return { nullValue: "NULL_VALUE" };
  if (typeof value === "string") return { stringValue: value };
  if (typeof value === "boolean") return { booleanValue: value };
  if (typeof value === "number") return Number.isInteger(value)
    ? { integerValue: String(value) }
    : { doubleValue: value };
  if (Array.isArray(value)) return { arrayValue: { values: value.map(encodeValue) } };
  if (typeof value === "object") {
    const fields = {};
    for (const [key, child] of Object.entries(value)) fields[key] = encodeValue(child);
    return { mapValue: { fields } };
  }
  return { stringValue: String(value) };
}

function decodeValue(value) {
  if (!value || typeof value !== "object") return null;
  if ("stringValue" in value) return value.stringValue;
  if ("integerValue" in value) return Number(value.integerValue);
  if ("doubleValue" in value) return Number(value.doubleValue);
  if ("booleanValue" in value) return value.booleanValue;
  if ("nullValue" in value) return null;
  if ("timestampValue" in value) return value.timestampValue;
  if ("arrayValue" in value) return (value.arrayValue?.values || []).map(decodeValue);
  if ("mapValue" in value) return decodeFields(value.mapValue?.fields || {});
  if ("referenceValue" in value) return value.referenceValue;
  return null;
}

function decodeFields(fields) {
  const result = {};
  for (const [key, value] of Object.entries(fields || {})) result[key] = decodeValue(value);
  return result;
}

function firestoreRoot(env) {
  const projectId = String(env.FIREBASE_PROJECT_ID || DEFAULT_PROJECT_ID).trim();
  return "https://firestore.googleapis.com/v1/projects/" +
    encodeURIComponent(projectId) + "/databases/(default)/documents";
}

async function loadServiceAccount(env) {
  if (typeof env.FIREBASE_SERVICE_ACCOUNT_JSON !== "string" || !env.FIREBASE_SERVICE_ACCOUNT_JSON.trim()) {
    throw new Error("Secret FIREBASE_SERVICE_ACCOUNT_JSON belum dipasang pada Worker.");
  }
  let account;
  try {
    account = JSON.parse(env.FIREBASE_SERVICE_ACCOUNT_JSON);
  } catch {
    throw new Error("Secret FIREBASE_SERVICE_ACCOUNT_JSON bukan JSON service account yang valid.");
  }
  if (!account.client_email || !account.private_key) {
    throw new Error("Service account memerlukan client_email dan private_key.");
  }
  return account;
}

export async function getFirestoreAccessToken(env) {
  const account = await loadServiceAccount(env);
  const cacheKey = account.client_email;
  const cached = TOKEN_CACHE.get(cacheKey);
  if (cached && cached.expiresAt > Date.now() + 60_000) return cached.token;

  const issuedAt = Math.floor(Date.now() / 1000);
  const header = base64Url(JSON.stringify({ alg: "RS256", typ: "JWT", kid: account.private_key_id }));
  const claims = base64Url(JSON.stringify({
    iss: account.client_email,
    scope: "https://www.googleapis.com/auth/datastore",
    aud: "https://oauth2.googleapis.com/token",
    iat: issuedAt,
    exp: issuedAt + 3600
  }));
  const unsigned = header + "." + claims;
  const privateKey = String(account.private_key)
    .replace(/\\n/g, "\n")
    .replace("-----BEGIN PRIVATE KEY-----", "")
    .replace("-----END PRIVATE KEY-----", "")
    .replace(/\s+/g, "");
  const cryptoKey = await crypto.subtle.importKey(
    "pkcs8",
    decodeBase64(privateKey),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signature = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    cryptoKey,
    new TextEncoder().encode(unsigned)
  );
  const assertion = unsigned + "." + base64Url(new Uint8Array(signature));
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion
    }),
    signal: AbortSignal.timeout(12_000)
  });
  if (!response.ok) throw new Error("Google OAuth service-account exchange failed (HTTP " + response.status + ").");
  const tokenResult = await response.json();
  if (!tokenResult.access_token) throw new Error("Google OAuth tidak mengembalikan access token.");
  const token = String(tokenResult.access_token);
  TOKEN_CACHE.set(cacheKey, {
    token,
    expiresAt: Date.now() + Math.max(60, Number(tokenResult.expires_in) || 3600) * 1000
  });
  return token;
}

function encodePath(path) {
  return String(path).split("/").filter(Boolean).map(encodeURIComponent).join("/");
}

export async function firestoreRequest(env, path, init = {}) {
  const token = await getFirestoreAccessToken(env);
  return fetch(firestoreRoot(env) + "/" + encodePath(path), {
    ...init,
    headers: {
      Authorization: "Bearer " + token,
      Accept: "application/json",
      ...(init.headers || {})
    },
    signal: init.signal || AbortSignal.timeout(15_000)
  });
}

export async function getFirestoreDocument(env, path) {
  const response = await firestoreRequest(env, path);
  if (response.status === 404) return null;
  if (!response.ok) throw new Error("Firestore read failed (HTTP " + response.status + ").");
  const payload = await response.json();
  return decodeFields(payload.fields || {});
}

export async function patchFirestoreDocument(env, path, values) {
  const params = new URLSearchParams();
  for (const key of Object.keys(values)) params.append("updateMask.fieldPaths", key);
  const response = await firestoreRequest(env, path + "?" + params.toString(), {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      fields: Object.fromEntries(
        Object.entries(values).map(([key, value]) => [key, encodeValue(value)])
      )
    })
  });
  if (!response.ok) throw new Error("Firestore write failed (HTTP " + response.status + ").");
  return response.json();
}

export async function listFirestoreCollection(env, collectionPath, pageSize = 200) {
  const token = await getFirestoreAccessToken(env);
  const root = firestoreRoot(env) + "/" + encodePath(collectionPath);
  const documents = [];
  let pageToken = "";
  do {
    const url = new URL(root);
    url.searchParams.set("pageSize", String(pageSize));
    if (pageToken) url.searchParams.set("pageToken", pageToken);
    const response = await fetch(url, {
      headers: { Authorization: "Bearer " + token, Accept: "application/json" },
      signal: AbortSignal.timeout(15_000)
    });
    if (response.status === 404) return documents;
    if (!response.ok) throw new Error("Firestore list failed (HTTP " + response.status + ").");
    const payload = await response.json();
    for (const document of payload.documents || []) {
      const id = String(document.name || "").split("/").pop();
      documents.push({ id, ...decodeFields(document.fields || {}) });
    }
    pageToken = payload.nextPageToken || "";
  } while (pageToken && documents.length < 1000);
  return documents;
}

export async function readPrivateProviderKeys(env, uid) {
  const document = await getFirestoreDocument(env, "users/" + uid + "/providerSecrets/apiKeys");
  const source = document?.apiKeys;
  if (!source || typeof source !== "object" || Array.isArray(source)) return {};
  const allowed = [
    "GEMINI_API_KEY", "GEMINI_API_KEY_DAILY_FAITH", "GEMINI_API_KEY_STORIES_3D",
    "GEMINI_API_KEY_FACTS_MYSTERIES", "OPENROUTER_API_KEY", "GROQ_API_KEY",
    "ELEVENLABS_API_KEY", "ELEVENLABS_API_KEY_DAILY_FAITH",
    "ELEVENLABS_API_KEY_STORIES_3D", "ELEVENLABS_API_KEY_FACTS_MYSTERIES"
  ];
  const result = {};
  for (const key of allowed) {
    const value = source[key];
    if (typeof value === "string" && value.trim().length >= 8 && value.length <= 4096) {
      result[key] = value.trim();
    }
  }
  return result;
}
