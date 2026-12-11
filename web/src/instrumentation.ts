/** Node-only start-up work lives in instrumentation-node.ts (DB migrations, orphan cleanup). */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") await (await import("./instrumentation-node")).registerNode();
}
