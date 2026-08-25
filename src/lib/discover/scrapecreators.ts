const API_BASE_URL = "https://api.scrapecreators.com";

export class ScrapeCreatorsError extends Error {
  constructor(
    message: string,
    public status?: number,
  ) {
    super(message);
    this.name = "ScrapeCreatorsError";
  }
}

export async function fetchScrapeCreators<T>(
  path: string,
  params: Record<string, string | number | boolean | undefined | null>,
  apiKey: string,
): Promise<T> {
  const url = new URL(path, API_BASE_URL);
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && String(value).length > 0) {
      url.searchParams.set(key, String(value));
    }
  }

  const resp = await fetch(url, {
    headers: {
      accept: "application/json",
      "x-api-key": apiKey,
    },
    cache: "no-store",
    signal: AbortSignal.timeout(20_000),
  }).catch((err: unknown) => {
    throw new ScrapeCreatorsError(
      err instanceof Error && err.name === "TimeoutError"
        ? "ScrapeCreators 请求超时"
        : "无法连接 ScrapeCreators",
    );
  });

  const text = await resp.text();
  let json: unknown;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    throw new ScrapeCreatorsError(`ScrapeCreators 返回了无效 JSON（HTTP ${resp.status}）`, resp.status);
  }

  if (!resp.ok) {
    const payload = json as { message?: unknown; error?: unknown } | null;
    const message =
      (typeof payload?.message === "string" && payload.message) ||
      (typeof payload?.error === "string" && payload.error) ||
      `ScrapeCreators 请求失败（HTTP ${resp.status}）`;
    throw new ScrapeCreatorsError(message, resp.status);
  }

  return json as T;
}
