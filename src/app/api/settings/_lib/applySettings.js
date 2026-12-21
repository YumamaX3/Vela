import crypto from "node:crypto";
import { applyOutboundProxyEnv } from "@/lib/network/outboundProxy";
import { resetComboRotation } from "open-sse/services/combo.js";
import * as log from "@/sse/utils/logger.js";

// Login verifies the user row before consulting its legacy settings mirror.
async function syncUserPassword(passwordHash) {
  try {
    const { DEFAULT_USERNAME } = await import("@/lib/auth/users.js");
    const { listUsers, setUserPassword, createUser } = await import("@/lib/db/repos/usersRepo.js");
    const [user] = await listUsers();
    if (user) await setUserPassword(user.id, passwordHash);
    else await createUser({ id: crypto.randomUUID(), username: DEFAULT_USERNAME, passwordHash });
  } catch (err) {
    log.error("SETTINGS", "credential row sync failed:", err?.message || err);
  }
}

/** Apply changes only after the store accepts the patch. Runtime consumers
 * receive the complete saved settings, including previously configured values. */
export async function applySettings(patch, settings) {
  const changed = (...keys) => keys.some((key) => Object.hasOwn(patch, key));

  if (changed("password") && patch.password) await syncUserPassword(patch.password);
  if (changed("outboundProxyEnabled", "outboundProxyUrl", "outboundNoProxy")) {
    applyOutboundProxyEnv(settings);
  }
  if (changed("streamStallTimeoutMs", "streamFirstChunkTimeoutMs", "fetchConnectTimeoutMs")) {
    const { applyNetworkTimeoutOverrides } = await import("open-sse/config/runtimeConfig.js");
    applyNetworkTimeoutOverrides(settings);
  }
  if (changed("budgetAlerts")) {
    import("@/sse/services/usageDigest.js")
      .then(({ configureDigestScheduler }) => configureDigestScheduler())
      .catch((error) => log.warn("SETTINGS", "scheduler configure failed:", error.message));
  }
  if (changed("comboStrategy", "comboStickyRoundRobinLimit", "comboStrategies")) {
    resetComboRotation();
  }
  if (changed("claudeAutoPing", "codexAutoPing")) {
    import("@/shared/services/quotaAutoPing")
      .then(({ configureQuotaAutoPing }) => configureQuotaAutoPing(settings))
      .catch((error) => log.warn("SETTINGS", "[AutoPing] settings update failed:", error.message));
  }
  if (changed("logTheme")) await log.refreshLogTheme({ force: true });
}
