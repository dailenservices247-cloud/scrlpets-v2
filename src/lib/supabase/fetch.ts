const REQUEST_TIMEOUT_MS = 20_000;
// Media uploads on slow uplinks legitimately exceed 10s; bound them at 60s.
const STORAGE_TIMEOUT_MS = 60_000;

function timeoutFor(input: Parameters<typeof fetch>[0]): number {
  const url =
    typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  return url.includes("/storage/v1/") ? STORAGE_TIMEOUT_MS : REQUEST_TIMEOUT_MS;
}

function isIdempotentMethod(
  input: Parameters<typeof fetch>[0],
  init: RequestInit,
): boolean {
  const method = (
    init.method ?? (typeof Request !== "undefined" && input instanceof Request ? input.method : "GET")
  ).toUpperCase();
  return method === "GET" || method === "HEAD";
}

function isTransientNetworkError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  if (err.message === "request_timeout") return true;
  const cause = (err as { cause?: { code?: string } }).cause;
  return (
    err.name === "TypeError" &&
    (cause?.code === "UND_ERR_CONNECT_TIMEOUT" ||
      cause?.code === "ECONNRESET" ||
      cause?.code === "ETIMEDOUT" ||
      cause?.code === "EAI_AGAIN")
  );
}

async function attemptFetch(
  input: Parameters<typeof fetch>[0],
  init: RequestInit,
): Promise<Response> {
  const controller = new AbortController();
  const timeout = globalThis.setTimeout(
    () => controller.abort(new Error("request_timeout")),
    timeoutFor(input),
  );
  const sourceSignal = init.signal;
  const abortFromSource = () => controller.abort(sourceSignal?.reason);
  sourceSignal?.addEventListener("abort", abortFromSource, { once: true });

  try {
    return await globalThis.fetch(input, { ...init, signal: controller.signal });
  } finally {
    globalThis.clearTimeout(timeout);
    sourceSignal?.removeEventListener("abort", abortFromSource);
  }
}

/** Prevent a stalled auth/data request from hanging the entire app shell, with one safe retry for GET/HEAD network blips. */
export const fetchWithTimeout: typeof fetch = async (input, init = {}) => {
  try {
    return await attemptFetch(input, init);
  } catch (err) {
    if (init.signal?.aborted || !isIdempotentMethod(input, init) || !isTransientNetworkError(err)) {
      throw err;
    }
    await new Promise((resolve) => globalThis.setTimeout(resolve, 250));
    return attemptFetch(input, init);
  }
};
