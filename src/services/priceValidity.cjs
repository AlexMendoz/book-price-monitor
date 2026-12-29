// A sync writes all snapshots in one transaction. Archive imports have no run_id.
const latestRunSql = 'SELECT run_id FROM price_snapshots WHERE run_id IS NOT NULL ORDER BY id DESC LIMIT 1';
const week = 7 * 24 * 60 * 60 * 1000;

function priceExpiresAt(snapshot, now = Date.now()) {
  const timestamp = Date.parse(snapshot.scrapedAt);
  const price = snapshot.discountedPrice;
  if (!snapshot.fromLatestRun || !Number.isFinite(price) || price <= 0 || !(timestamp <= now)) return 0;
  return timestamp + week > now ? timestamp + week : 0;
}

module.exports = { latestRunSql, priceExpiresAt };
