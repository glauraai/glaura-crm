/**
 * GTM tier routing: S tier -> founders, A tier -> sales reps.
 *
 * Usage:
 *   npm run gtm:route                       # dry-run (default)
 *   npm run gtm:route -- --apply            # write assignments + tasks
 *   npm run gtm:route -- --apply --force    # also bypass the tierRoutingEnabled flag
 */
import { loadEnvConfig } from "@next/env";

loadEnvConfig(process.cwd());

async function main() {
  // imported dynamically so loadEnvConfig has already run.
  const { runTierAssignment } = await import("../src/lib/gtm/tier-assignment");
  const apply = process.argv.includes("--apply");
  const force = process.argv.includes("--force");
  const summary = await runTierAssignment({ dryRun: !apply, force });
  console.log(`[route-tiers] ${apply ? "APPLY" : "DRY-RUN"}`, JSON.stringify(summary, null, 2));
}

main()
  .catch((err) => {
    console.error("[route-tiers] failed:", err);
    process.exitCode = 1;
  })
  .finally(() => process.exit());
