import {
  deliveryMaxQueueDays,
  patchHubDeliveryMaxQueueDays,
} from "../../../src/hub-link/hub-loop";

describe("hub.delivery_max_queue_days", () => {
  it("is 7 when unset, and reads the set value", () => {
    expect(deliveryMaxQueueDays({})).toBe(7);
    expect(deliveryMaxQueueDays({ hub: { delivery_max_queue_days: 3 } })).toBe(
      3,
    );
  });

  it("falls back to 7 on junk in the file", () => {
    for (const bad of [0, -1, 1.5, "x", 400, null])
      expect(
        deliveryMaxQueueDays({ hub: { delivery_max_queue_days: bad } }),
      ).toBe(7);
  });

  it("sets a whole number of days, 1 to 365, and keeps the rest of hub", () => {
    const u: Record<string, unknown> = { hub: { groups: true } };
    expect(patchHubDeliveryMaxQueueDays(u, 30)).toEqual({ ok: true });
    expect(u.hub).toEqual({ groups: true, delivery_max_queue_days: 30 });
  });

  it("null clears it, and drops an empty hub block", () => {
    const u: Record<string, unknown> = {
      hub: { delivery_max_queue_days: 30 },
    };
    expect(patchHubDeliveryMaxQueueDays(u, null)).toEqual({ ok: true });
    expect(u.hub).toBeUndefined();
  });

  it("refuses anything else, naming the key", () => {
    for (const bad of [0, 366, 1.5, "7", true]) {
      const u: Record<string, unknown> = {};
      const r = patchHubDeliveryMaxQueueDays(u, bad);
      expect(r.ok).toBe(false);
      expect((r as { error: string }).error).toMatch(
        /hub\.delivery_max_queue_days/,
      );
      expect(u.hub).toBeUndefined();
    }
  });
});
