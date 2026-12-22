import { eq, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { setItems, sets } from "../db/schema";
import { isSkip } from "../analytics/common";
import { songPlaysSince } from "../library/outcomes";

export function refreshSetOutcomes(db: Db) {
  const items = db
    .select({ id: setItems.id, songKey: setItems.songKey, since: sql<number>`coalesce(${sets.savedAt}, ${sets.createdAt})` })
    .from(setItems)
    .innerJoin(sets, eq(sets.id, setItems.setId))
    .all();
  let updated = 0;
  db.transaction((tx) => {
    for (const item of items) {
      const plays = songPlaysSince(db, item.songKey, item.since);
      tx.update(setItems)
        .set({
          playsAfter: plays.length,
          finished: plays.filter((p) => p.outcome === "through").length,
          skipped: plays.filter((p) => isSkip(p.outcome)).length,
          firstPlayedAt: plays[0]?.ts ?? null,
        })
        .where(eq(setItems.id, item.id))
        .run();
      updated++;
    }
  });
  return { items: updated };
}
