/** Server start: apply DB migrations, then clean orphaned files and expired operation history now and every 6 h (accounts only). */
export async function registerNode() {
  if (!process.env.DATABASE_URL) return;
  const { migrateDb } = await import("./lib/db");
  const { cleanupOrphans } = await import("./lib/account/history");
  const { cleanupSignOrphans } = await import("./lib/account/signreq");
  const { purgeOperations } = await import("./lib/account/operations");
  for (let i = 1; ; i++) {
    try {
      await migrateDb();
      break;
    } catch (e) {
      // postgres may still be starting
      if (i >= 10) return console.error("[db] migrations failed", e);
      await new Promise((r) => setTimeout(r, 3000));
    }
  }
  const clean = async () => {
    try {
      const h = await cleanupOrphans();
      const s = await cleanupSignOrphans();
      const o = await purgeOperations();
      if (o) console.log(`[cleanup] operations older than retention=${o}`);
      if (h.files || h.records || s) console.log(`[cleanup] history files=${h.files} records=${h.records} sign=${s}`);
    } catch (e) {
      console.error("[cleanup] failed", e);
    }
  };
  void clean();
  setInterval(clean, 6 * 3600_000).unref();
}
