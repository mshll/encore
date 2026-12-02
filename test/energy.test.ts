import { describe, expect, test } from "bun:test";
import { energyVerdict } from "../src/analytics/tags";

type Block = { hour: number; energy: number; listens: number };

/** `days` days of listening at each hour, each day `listens` songs whose energies sum to `listens * level`. */
function steady(hours: number[], days: number, level: number, listens = 4): Block[] {
  return hours.flatMap((hour) => Array.from({ length: days }, () => ({ hour, energy: level * listens, listens })));
}

/** Days alternating between two levels, so the hour's days disagree with each other. */
function swinging(hour: number, days: number, low: number, high: number, listens = 4): Block[] {
  return Array.from({ length: days }, (_, i) => ({ hour, energy: (i % 2 ? high : low) * listens, listens }));
}

const ALL = Array.from({ length: 24 }, (_, h) => h);

describe("energy verdict", () => {
  test("no listens: unknown, no average", () => {
    const r = energyVerdict([]);

    expect([r.average, r.verdict, r.hours.every((h) => h.difference === null && !h.standsOut)]).toEqual([null, "unknown", true]);
  });

  test("every hour close to the average is level", () => {
    const blocks = [...steady(ALL.slice(0, 12), 25, 2.7), ...steady(ALL.slice(12), 25, 2.8)];

    const r = energyVerdict(blocks);

    expect([r.average, r.verdict, r.hours.filter((h) => h.standsOut).length]).toEqual([2.75, "level", 0]);
  });

  test("an hour clearly apart on many days varies", () => {
    const blocks = [...steady(ALL.filter((h) => h !== 7), 25, 2.8), ...swinging(7, 25, 1.9, 2.1)];

    const r = energyVerdict(blocks);

    expect(r.verdict).toBe("varies");
    expect(r.hours.filter((h) => h.standsOut).map((h) => h.hour)).toEqual([7]);
    expect(r.hours[7]!.difference).toBeLessThan(-0.25);
  });

  test("a difference whose days disagree widely does not stand out", () => {
    const blocks = [...steady(ALL.filter((h) => h !== 7), 25, 2.8), ...swinging(7, 21, 1, 4)];

    const r = energyVerdict(blocks);

    expect(Math.abs(r.hours[7]!.difference!)).toBeGreaterThanOrEqual(0.25);
    expect([r.hours[7]!.standsOut, r.verdict]).toEqual([false, "level"]);
  });

  test("an hour with listens on too few days is not judged, however far it is", () => {
    const blocks = [...steady(ALL.filter((h) => h !== 3), 25, 2.8), ...steady([3], 19, 5)];

    const r = energyVerdict(blocks);

    expect([r.hours[3]!.days, r.hours[3]!.difference, r.hours[3]!.standsOut, r.verdict]).toEqual([19, null, false, "level"]);
  });

  test("fewer than 12 judged hours cannot be called level", () => {
    const r = energyVerdict(steady(ALL.slice(0, 11), 25, 2.8));

    expect(r.verdict).toBe("unknown");
  });
});
