import * as SecureStore from "expo-secure-store";
import * as Crypto from "expo-crypto";
import * as Browser from "expo-web-browser";
import type { User } from "../../lib/server/contracts";
export type {
  User,
  Profile,
  Task,
  Bid,
  Review,
} from "../../lib/server/contracts";
import {origin} from './config';
import {nativeAnalytics} from './analytics';
export {origin} from './config';
type Session = {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  user: User;
};
let session: Session | null = null,
  epoch = 0,
  refreshing: Promise<void> | null = null;
const listeners = new Set<() => void>();
export function onSessionCleared(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
let storageWrites: Promise<unknown> = Promise.resolve();
const storageKey = "blizko.session.v1";
export class ApiError extends Error {
  constructor(
    public code: string,
    public status = 0,
  ) {
    super(code);
  }
}
export async function restore() {
  const raw = await SecureStore.getItemAsync(storageKey);
  if (raw) {
    try {
      const s = JSON.parse(raw);
      if (
        s.apiOrigin === origin &&
        typeof s.refreshToken === "string" &&
        typeof s.accessToken === "string"
      )
        session = s;
      else await clearSession();
    } catch {
      await clearSession();
    }
  }
  return session?.user || null;
}
export function headers() {
  return session
    ? { Authorization: `Bearer ${session.accessToken}` }
    : { Authorization: "" };
}
export async function clearSession() {
  epoch++;
  session = null;
  nativeAnalytics.setIdentity(null);
  for (const fn of listeners) fn();
  storageWrites = storageWrites
    .catch(() => {})
    .then(() => SecureStore.deleteItemAsync(storageKey));
  await storageWrites;
}
async function save(s: Session, generation = epoch) {
  storageWrites = storageWrites
    .catch(() => {})
    .then(async () => {
      if (generation !== epoch) throw new ApiError("AUTH_REQUIRED", 401);
      await SecureStore.setItemAsync(
        storageKey,
        JSON.stringify({ ...s, apiOrigin: origin }),
        {
          keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
        },
      );
    });
  await storageWrites;
  if (generation !== epoch) throw new ApiError("AUTH_REQUIRED", 401);
  session = s;
  nativeAnalytics.setIdentity(s.user.id);
}
async function raw(path: string, init: RequestInit = {}) {
  if (!path.startsWith("/") || path.startsWith("//"))
    throw new Error("INVALID_PATH");
  const controller = new AbortController(),
    timer = setTimeout(() => controller.abort(), 25000);
  const trace=nativeAnalytics.trace(path,init);
  let status=0;
  try {
    const response = await fetch(`${origin}/api${path}`, {
      ...init,
      signal: controller.signal,
      credentials: "omit",
      headers: { "Content-Type": "application/json", ...init.headers, ...trace?.headers },
    });
    const data = await response.json();
    status=response.status;
    if (!response.ok)
      throw new ApiError(data.error?.code || "REQUEST_FAILED", response.status);
    return data;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError("NETWORK_ERROR");
  } finally {
    nativeAnalytics.settle(trace,status);
    clearTimeout(timer);
  }
}
async function refresh() {
  if (!session) throw new ApiError("AUTH_REQUIRED", 401);
  if (!refreshing) {
    const previous = session.refreshToken,
      generation = epoch;
    refreshing = (async () => {
      try {
        const s = await raw("/mobile/auth/refresh", {
          method: "POST",
          body: JSON.stringify({ refreshToken: previous }),
        });
        if (generation !== epoch) throw new ApiError("AUTH_REQUIRED", 401);
        await save(s, generation);
      } catch (error) {
        if (generation === epoch) await clearSession();
        throw error;
      }
    })().finally(() => {
      refreshing = null;
    });
  }
  await refreshing;
}
export async function api<T = any>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const generation = epoch, authenticated = Boolean(session);
  try {
    const result = await raw(path, {
      ...init,
      headers: { ...headers(), ...init.headers },
    });
    if (generation !== epoch) throw new ApiError("AUTH_REQUIRED", 401);
    return result;
  } catch (e) {
    if (generation !== epoch) throw new ApiError("AUTH_REQUIRED", 401);
    if (e instanceof ApiError && e.status === 401 && authenticated && session) {
      await refresh();
      if (generation !== epoch) throw new ApiError("AUTH_REQUIRED", 401);
      const result = await raw(path, { ...init, headers: { ...headers(), ...init.headers } });
      if (generation !== epoch) throw new ApiError("AUTH_REQUIRED", 401);
      return result;
    }
    throw e;
  }
}
export async function login(provider: string) {
  const generation = epoch;
  nativeAnalytics.emit('sign_in','started');
  const verifier = Array.from(await Crypto.getRandomBytesAsync(32), (b) =>
      b.toString(16).padStart(2, "0"),
    ).join(""),
    state = Crypto.randomUUID();
  const challenge = (
    await Crypto.digestStringAsync(
      Crypto.CryptoDigestAlgorithm.SHA256,
      verifier,
      { encoding: Crypto.CryptoEncoding.BASE64 },
    )
  )
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
  const redirect = "blizko://auth/callback";
  const start = await raw(
    `/mobile/auth/start?${new URLSearchParams({ provider, code_challenge: challenge, redirect_uri: redirect, state })}`,
  );
  if (typeof start.url !== "string" || !start.url.startsWith(origin + "/"))
    throw new Error("INVALID_AUTH_URL");
  const result = await Browser.openAuthSessionAsync(start.url, redirect);
  if (result.type !== "success") {
    nativeAnalytics.emit('sign_in','cancelled',{reason:'user_cancel'});
    return null;
  }
  if (generation !== epoch) throw new ApiError("AUTH_REQUIRED", 401);
  const callback = new URL(result.url);
  if (
    `${callback.protocol}//${callback.host}${callback.pathname}` !== redirect ||
    callback.searchParams.get("state") !== state
  )
    throw new Error("AUTH_STATE_MISMATCH");
  const code = callback.searchParams.get("code");
  if (!code) throw new Error("AUTH_CANCELLED");
  const s = await raw("/mobile/auth/exchange", {
    method: "POST",
    body: JSON.stringify({
      code,
      code_verifier: verifier,
      redirect_uri: redirect,
    }),
  });
  await save(s, generation);
  return s.user as User;
}
export async function logout() {
  const token = session?.refreshToken;
  await clearSession();
  if (token)
    await raw("/mobile/auth/logout", {
      method: "POST",
      body: JSON.stringify({ refreshToken: token }),
    });
}
// Uncertain retries keep the exact UUID and payload in memory; no private drafts on disk.
const operations = new Map<
  string,
  { path: string; body: string; method: string }
>();
export function pending(key: string) {
  return operations.has(key);
}
export function resetOperations() {
  operations.clear();
}
export async function mutate<T = any>(
  key: string,
  path: string,
  payload: Record<string, unknown> = {},
  method = "POST",
): Promise<T> {
  let op = operations.get(key);
  if (!op) {
    op = {
      path,
      method,
      body: JSON.stringify({
        ...payload,
        clientId: payload.clientId || Crypto.randomUUID(),
      }),
    };
    operations.set(key, op);
  }
  try {
    const result = await api<T>(op.path, { method: op.method, body: op.body });
    if (operations.get(key) === op) operations.delete(key);
    return result;
  } catch (e) {
    if (operations.get(key) === op && e instanceof ApiError && e.status > 0 && e.status < 500)
      operations.delete(key);
    throw e;
  }
}

export async function rememberDeletion(id: string) {
  await SecureStore.setItemAsync("blizko.deletion.v1", id, {
    keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  });
}
export async function deletionReceipt() {
  return SecureStore.getItemAsync("blizko.deletion.v1");
}
