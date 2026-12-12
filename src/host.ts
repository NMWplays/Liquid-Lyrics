type Listener = (value?: any) => void;

const spicetify = (): any => (window as any).Spicetify;
const platform = (): any => spicetify()?.Platform;
const playerApi = (): any => platform()?.PlayerAPI;

class Emitter {
  private listeners = new Map<string, Set<Listener>>();

  on(type: string, listener: Listener): () => void {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type)!.add(listener);
    return () => this.off(type, listener);
  }

  off(type: string, listener: Listener): void {
    this.listeners.get(type)?.delete(listener);
  }

  count(type: string): number {
    return this.listeners.get(type)?.size ?? 0;
  }

  emit(type: string, value?: any): void {
    for (const listener of [...(this.listeners.get(type) ?? [])]) {
      try {
        listener(value);
      } catch (error) {
        console.error(error);
      }
    }
  }
}

function waitFor<T>(read: () => T, interval = 100): Promise<NonNullable<T>> {
  return new Promise((resolve) => {
    const check = () => {
      let value: T | undefined;
      try {
        value = read();
      } catch {}
      if (value) resolve(value as NonNullable<T>);
      else setTimeout(check, interval);
    };
    check();
  });
}

function playerState(): any {
  const api = playerApi();
  return (api && (api._state || api.getState?.())) || null;
}

const REPEAT_MODES = ["off", "context", "track"];
const playerEvents = new Emitter();
const queueEvents = new Emitter();
let lastVolume = 0.5;

function libraryHas(uri: string): boolean | undefined {
  const library = platform()?.LibraryAPI;
  if (typeof library?.containsSync !== "function") return undefined;
  try {
    const known = library.containsSync(uri);
    return typeof known === "boolean" ? known : undefined;
  } catch {
    return undefined;
  }
}

function muteHelper(): any {
  return platform()?.PlaybackAPI?.getMuteHelper?.() ?? null;
}

const Player = {
  get state(): any {
    const s = playerState();
    return s?.item ? s : null;
  },
  get track(): any {
    return playerState()?.item ?? null;
  },
  get isPlaying(): boolean {
    const s = playerState();
    return !!s && s.isPaused === false;
  },
  get position(): number {
    const s = playerState();
    if (!s?.item) return 0;
    const at = (s.isPaused ? 0 : (Date.now() - s.timestamp) * (s.speed || 1)) + s.positionAsOfTimestamp;
    return Math.max(0, Math.min(at, s.duration || at));
  },
  get duration(): number {
    return playerState()?.duration || 0;
  },
  get progress(): number {
    const d = Player.duration;
    return d ? Player.position / d : 0;
  },
  get shuffle(): boolean {
    return !!playerState()?.shuffle;
  },
  get repeat(): string {
    return REPEAT_MODES[playerState()?.repeat || 0];
  },
  get volume(): number {
    const playback = platform()?.PlaybackAPI;
    if (!playback) return 0;
    return typeof playback._volume === "number" ? playback._volume : playback.__volume || 0;
  },
  get muted(): boolean {
    const helper = muteHelper();
    return typeof helper?.isMuted === "function" ? !!helper.isMuted() : Player.volume === 0;
  },
  get liked(): boolean {
    const item = Player.track;
    if (!item) return false;
    const known = libraryHas(item.uri);
    return known !== undefined ? known : item.metadata?.["collection.in_collection"] === "true";
  },
  get service(): any {
    return playerApi();
  },
  play: () => playerApi().resume(),
  pause: () => playerApi().pause(),
  toggle: () => (Player.isPlaying ? Player.pause() : Player.play()),
  next: () => playerApi().skipToNext(),
  previous: () => playerApi().skipToPrevious(),
  seek: (ms: number) => playerApi().seekTo(Math.max(0, Math.round(ms))),
  seekBy: (ms: number) => (ms >= 0 ? playerApi().seekForward(ms) : playerApi().seekBackward(-ms)),
  volumeUp: () => platform().PlaybackAPI.raiseVolume(),
  volumeDown: () => platform().PlaybackAPI.lowerVolume(),
  setShuffle: (on: boolean) => playerApi().setShuffle(!!on),
  setRepeat: (mode: string | number) => {
    const index = typeof mode === "number" ? mode : REPEAT_MODES.indexOf(mode);
    if (index < 0) throw new Error('Player.setRepeat: use "off", "context" or "track".');
    return playerApi().setRepeat(index);
  },
  setVolume: (level: number) => platform().PlaybackAPI.setVolume(Math.max(0, Math.min(1, level))),
  setMuted: (muted: boolean) => {
    const helper = muteHelper();
    if (typeof helper?.mute === "function" && typeof helper?.unmute === "function") {
      return muted ? helper.mute() : helper.unmute();
    }
    if (muted) {
      lastVolume = Player.volume || lastVolume;
      return Player.setVolume(0);
    }
    return Player.setVolume(lastVolume);
  },
  on: (type: string, listener: Listener) => playerEvents.on(type, listener),
  off: (type: string, listener: Listener) => playerEvents.off(type, listener),
};

void waitFor(() => playerApi()?._events).then((events) => {
  let last = Player.state;
  events.addListener("update", () => {
    const current = Player.state;
    playerEvents.emit("state", current);
    if (last?.item?.uri !== current?.item?.uri) playerEvents.emit("track", current);
    if (last?.isPaused !== current?.isPaused) playerEvents.emit("playpause", current);
    last = current;
  });
  events.addListener("queue_update", () => queueEvents.emit("change", Queue.next));
  setInterval(() => {
    if (playerEvents.count("progress") > 0 && Player.isPlaying) playerEvents.emit("progress", Player.position);
  }, 100);
});

function queueState(): any {
  const queue = playerApi()?._queue;
  return queue?._queue || queue?._state || { nextTracks: [], prevTracks: [] };
}

function queueEntry(raw: any): any {
  const track = raw?.contextTrack ?? raw ?? {};
  const meta = track.metadata || {};
  return {
    uri: track.uri,
    uid: track.uid,
    title: meta.title,
    artist: meta.artist_name,
    album: meta.album_title,
    image: meta.image_url,
    provider: raw?.provider,
  };
}

const Queue = {
  get next(): any[] {
    return (queueState().nextTracks || []).map(queueEntry);
  },
  get previous(): any[] {
    return (queueState().prevTracks || []).map(queueEntry);
  },
  get current(): any {
    return queueState().track ? queueEntry(queueState().track) : null;
  },
  on: (type: string, listener: Listener) => queueEvents.on(type, listener),
};

const Navigation = {
  get path(): string {
    return platform()?.History?.location?.pathname || "/";
  },
  go: (path: string) => platform().History.push(path),
};

function accessToken(): string | undefined {
  return platform()?.AuthorizationAPI?.getState?.()?.token?.accessToken;
}

async function request(method: string, url: string, options: { body?: any; headers?: Record<string, string>; query?: Record<string, string> } = {}): Promise<any> {
  if (/^(sp|wg|hm):\/\//.test(url)) {
    return spicetify().CosmosAsync.resolve(method, url, options.body, options.headers).then((response: any) =>
      response && typeof response === "object" && "body" in response ? response : { status: 200, headers: {}, body: response },
    );
  }
  const target = new URL(url);
  const headers: Record<string, string> = { ...options.headers };
  const isWebApi = target.hostname === "api.spotify.com";
  const isSpClient = /spclient/.test(target.hostname) && /spotify\.com$/.test(target.hostname);
  if (isWebApi || isSpClient) headers.Authorization = `Bearer ${accessToken()}`;
  if (isSpClient) {
    headers["Spotify-App-Version"] = platform()?.version;
    if (platform()?.PlatformData?.app_platform) headers["App-Platform"] = platform().PlatformData.app_platform;
  }
  for (const [key, value] of Object.entries(options.query || {})) target.searchParams.append(key, value);
  const init: RequestInit = { method, headers };
  if (options.body !== undefined && options.body !== null) {
    const body = options.body;
    if (typeof body === "string" || body instanceof Blob || body instanceof FormData || body instanceof ArrayBuffer) {
      init.body = body;
    } else {
      init.body = JSON.stringify(body);
      headers["Content-Type"] ||= "application/json";
    }
  }
  const response = await fetch(target.toString(), init);
  const text = await response.text();
  let body: any = text;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {}
  return { status: response.status, headers: {}, body };
}

function bodyOf(method: string) {
  return async (url: string, options?: any) => {
    const response = await request(method, url, options);
    if (response.status >= 400) {
      const message = response.body?.error?.message || response.body?.error || `Request failed with status ${response.status}`;
      const error: any = new Error(String(message));
      error.status = response.status;
      error.body = response.body;
      throw error;
    }
    return response.body;
  };
}

const Http = {
  get: bodyOf("GET"),
  post: bodyOf("POST"),
  put: bodyOf("PUT"),
  delete: bodyOf("DELETE"),
};

async function graphql(name: string, variables: Record<string, any>): Promise<any> {
  const gql = spicetify()?.GraphQL;
  const definition = gql?.Definitions?.[name];
  if (!definition) return null;
  const result = await gql.Request(definition, variables);
  return result?.data ?? null;
}

const IMAGE_PLANS: Record<string, [string, (data: any) => any]> = {
  track: ["getTrack", (d) => d?.trackUnion?.albumOfTrack?.coverArt],
  album: ["getAlbum", (d) => d?.albumUnion?.coverArt],
  artist: ["queryArtistOverview", (d) => d?.artistUnion?.visuals?.avatarImage],
  playlist: ["fetchPlaylistMetadata", (d) => d?.playlistV2?.images?.items?.[0]],
};

async function imageOf(value: string): Promise<string | null> {
  if (/^https?:|^spotify:image:/.test(value)) return value;
  const current = Player.track;
  if (current?.uri === value) {
    const meta = current.metadata || {};
    const image = meta.image_xlarge_url || meta.image_large_url || meta.image_url;
    if (image) return image;
  }
  const plan = IMAGE_PLANS[value.split(":")[1]];
  if (!plan) return null;
  const data = await graphql(plan[0], {
    uri: value,
    locale: "",
    offset: 0,
    limit: 1,
    includePrerelease: false,
    enableWatchFeedEntrypoint: false,
  });
  const art = plan[1](data);
  return (art?.sources ? art.sources[0] : art)?.url ?? null;
}

const hex = (color: any): string | undefined => color?.hex || (typeof color === "string" ? color : undefined);

const Colors = {
  async extract(value: string): Promise<{ raw?: string; light?: string; dark?: string; isFallback?: boolean }> {
    try {
      const image = await imageOf(value);
      if (image) {
        const data = await graphql("fetchExtractedColors", { imageUris: [image], uris: [image] });
        const entry = data?.extractedColors?.[0];
        if (entry) {
          return {
            raw: hex(entry.colorRaw),
            light: hex(entry.colorLight),
            dark: hex(entry.colorDark),
            isFallback: !!entry.colorRaw?.isFallback,
          };
        }
      }
    } catch {}
    const colors = await spicetify()?.colorExtractor?.(value);
    if (!colors) throw new Error(`Spotify returned no colors for ${value}.`);
    return { raw: colors.VIBRANT || colors.PROMINENT, light: colors.LIGHT_VIBRANT, dark: colors.DARK_VIBRANT };
  },
};

const Locale = {
  get language(): string {
    const locale = spicetify()?.Locale;
    try {
      if (typeof locale?.getLocaleForTranslation === "function") return String(locale.getLocaleForTranslation());
      if (locale?._localeForTranslation?.baseName) return String(locale._localeForTranslation.baseName);
      if (typeof locale?.getLocale === "function") return String(locale.getLocale());
    } catch {}
    return navigator.language || "en";
  },
};

const Audio = {
  analysis(uri?: string): Promise<any> {
    const target = uri || Player.track?.uri;
    const [, type, id] = String(target || "").split(":");
    if (type !== "track" || !id) return Promise.reject(new Error("Audio.analysis needs a track URI."));
    return Http.get(`https://spclient.wg.spotify.com/audio-attributes/v1/audio-analysis/${id}?format=json`);
  },
};

const Topbar = {
  add(options: { label: string; icon: string; side?: "left" | "right"; onClick: () => void }): { element: HTMLElement; remove(): void } {
    const button = new (spicetify().Topbar.Button)(options.label, options.icon, options.onClick, false, options.side === "right");
    return {
      element: button.element,
      remove: () => button.deregister?.(),
    };
  },
};

const ProfileMenu = {
  add(options: { label: string; icon?: string; onSelect: () => void }): { remove(): void } {
    const item = new (spicetify().Menu.Item)(options.label, false, options.onSelect, options.icon);
    item.register();
    return { remove: () => item.deregister?.() };
  },
};

export function notify(message: string, options: { type?: "error"; duration?: number } = {}): void {
  const show = spicetify()?.showNotification;
  if (typeof show === "function") show(message, options.type === "error", options.duration);
  else console.log(message);
}

export const host: any = {
  Player,
  Queue,
  Navigation,
  Http,
  Colors,
  Locale,
  Audio,
  Topbar,
  ProfileMenu,
  notify,
  get Platform(): any {
    return platform();
  },
  get React(): any {
    return spicetify()?.React;
  },
  get ReactDOM(): any {
    return spicetify()?.ReactDOM;
  },
  get Mousetrap(): any {
    return spicetify()?.Mousetrap;
  },
  get Components(): any {
    const c = spicetify()?.ReactComponent || {};
    return { ContextMenu: c.ContextMenu, Menu: c.Menu, MenuItem: c.MenuItem, SubMenuItem: c.MenuSubMenuItem };
  },
};

export const isHostReady = (): boolean =>
  !!(playerApi() && platform()?.History && spicetify()?.React && spicetify()?.ReactDOM && spicetify()?.CosmosAsync);

export const whenHostReady = (): Promise<boolean> => waitFor(isHostReady);
