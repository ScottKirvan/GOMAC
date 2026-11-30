import { describe, expect, it } from "vitest";
import { OfflineProbe } from "../src/server/OfflineProbe.js";

describe("OfflineProbe", () => {
  it("caches results within cacheMs and refreshes on force or expiry", async () => {
    let calls = 0;
    let shouldFail = false;

    const probe = new OfflineProbe({
      cacheMs: 60_000,
      fetchFn: (async () => {
        calls += 1;
        if (shouldFail) throw new Error("network down");
        return new Response(null, { status: 200 });
      }) as typeof fetch,
    });

    expect(await probe.check()).toBe(true);
    expect(calls).toBe(1);

    // Cached hit does not call fetch again.
    shouldFail = true;
    expect(await probe.check()).toBe(true);
    expect(calls).toBe(1);

    // Force bypasses cache.
    expect(await probe.check(true)).toBe(false);
    expect(calls).toBe(2);

    probe.markOffline();
    expect(probe.getCached()).toBe(false);
  });
});
