import { vi } from "vitest";

// In-memory stand-in for next/cache. unstable_cache memoises by key and records its options; updateTag drops tagged entries.
// Use: vi.mock("next/cache", async () => (await import("@/test/next-cache-mock")).nextCacheMock.module)
type Entry = { value: unknown; tags: string[] };
export type CacheCall = { keyParts: string[]; revalidate?: number | false; tags: string[]; hit: boolean };

function create() {
  const store = new Map<string, Entry>();
  const calls: CacheCall[] = [];
  const dropTag = (tag: string) => { for (const [k, e] of store) if (e.tags.includes(tag)) store.delete(k); };
  const updateTag = vi.fn(dropTag);
  return {
    store, calls, updateTag,
    reset() { store.clear(); calls.length = 0; updateTag.mockReset(); updateTag.mockImplementation(dropTag); },
    module: {
      revalidatePath: vi.fn(),
      revalidateTag: vi.fn(),
      updateTag: (tag: string) => updateTag(tag),
      unstable_cache: (fn: (...a: unknown[]) => Promise<unknown>, keyParts: string[] = [], opts: { revalidate?: number | false; tags?: string[] } = {}) =>
        async (...args: unknown[]) => {
          const key = JSON.stringify([keyParts, args]);
          const tags = opts.tags ?? [];
          const hit = store.get(key);
          calls.push({ keyParts, revalidate: opts.revalidate, tags, hit: Boolean(hit) });
          if (hit) return hit.value;
          const value = await fn(...args);
          store.set(key, { value, tags });
          return value;
        },
    },
  };
}

export const nextCacheMock = create();
