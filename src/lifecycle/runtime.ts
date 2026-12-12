export function onStop(_fn: () => void): void {}

export function patch<T extends object, K extends keyof T>(obj: T, key: K, value: T[K]): void {
  (obj as any)[key] = value;
}

export function patchDescriptor(obj: object, key: PropertyKey, descriptor: PropertyDescriptor): void {
  Object.defineProperty(obj, key, descriptor);
}
