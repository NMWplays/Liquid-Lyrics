import type { Lyrics, APIResponse, FetchOptions, LyricsHandler } from "@/lib/api/types";
import { PROVIDERS_ORDER, type LyricsProviders } from "@/constants";
import { fetchSpotify } from "@/lib/api/providers/spotify";
import { getCustomSync } from "@/lib/customSync/store";

const handlers: Partial<Record<LyricsProviders, LyricsHandler>> = {
  spotify: { id: "spotify", fetch: fetchSpotify },
};

const cache = new Map<string, Lyrics>();

export async function getLyrics(options: FetchOptions): Promise<APIResponse<Lyrics>> {
  const cacheKey = options.id;

  const custom = getCustomSync(options.uri ?? options.id);
  if (custom) {
    return { status: "success", data: custom.lyrics };
  }

  if (!options.forceRefresh && cache.has(cacheKey)) {
    return { status: "success", data: cache.get(cacheKey)! };
  }

  let sawMissingLyrics = false;

  for (const providerId of PROVIDERS_ORDER) {
    const handler = handlers[providerId];
    if (!handler) continue;

    const result = await handler.fetch(options);

    if (result.status === "success" && result.data) {
      if (!hasRenderableContent(result.data)) {
        sawMissingLyrics = true;
        continue;
      }

      cache.set(cacheKey, result.data);
      return result;
    }

    if (result.status === "missing_lyrics") {
      sawMissingLyrics = true;
      continue;
    }
  }

  if (sawMissingLyrics) {
    return { status: "missing_lyrics", data: null };
  }

  return {
    status: "error",
    data: null,
    error: { code: "NO_PROVIDERS", message: "All providers failed" },
  };
}

export function clearLyricsCache() {
  cache.clear();
}

function hasRenderableContent(data: Lyrics): boolean {
  if (data.Type === "Static") {
    return (data.Lines ?? []).some((line) => String(line.Text ?? "").trim().length > 0);
  }
  return (data.Content ?? []).length > 0;
}
