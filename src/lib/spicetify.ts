import { host, isHostReady, notify as hostNotify } from "@/host";

export type PlayerEvent = "track" | "playpause" | "state" | "progress";

export const isPlatformReady = (): boolean => isHostReady();

export const player = (): any => host.Player;

export const platform = (): any => host.Platform;

export const http = (): any => host.Http;

export function currentItem(): any {
  return player()?.track ?? null;
}

export function currentUri(): string {
  return String(currentItem()?.uri ?? "");
}

export function onPlayer(type: PlayerEvent, listener: (state?: any) => void): () => void {
  return player().on(type, listener);
}

export function navigate(path: string): void {
  host.Navigation.go(path);
}

export function notify(message: string): void {
  hostNotify(message);
}

export function watchWindowControls(): void {
  document.documentElement.classList.remove("ll-custom-window-controls");
}

export function windowControlsStrip(): { width: number; height: number } {
  return { width: 135, height: 64 };
}

export async function extractColors(uri: string): Promise<{ raw?: string; light?: string; dark?: string } | null> {
  try {
    return (await host.Colors.extract(uri)) ?? null;
  } catch {
    return null;
  }
}
