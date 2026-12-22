import { Buffer } from 'buffer';

if (typeof globalThis.Buffer === 'undefined') {
  (globalThis as unknown as { Buffer: typeof Buffer }).Buffer = Buffer;
}
if (typeof window !== 'undefined' && typeof (window as unknown as { Buffer?: typeof Buffer }).Buffer === 'undefined') {
  (window as unknown as { Buffer: typeof Buffer }).Buffer = Buffer;
}
