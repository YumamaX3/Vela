import bcrypt from "bcryptjs";
import { getSettings } from "@/lib/localDb";
import { WRITABLE_SETTING_KEYS, resolveLogRetention } from "@/lib/db/repos/settingsDefaults.js";
import { mergeNotificationPatch } from "@/lib/notificationsSettings.js";
import { validateUserInjectors } from "open-sse/rtk/injectorScripts.js";
import * as log from "@/sse/utils/logger.js";

const PROTECTED_SETTING_KEYS = ["password", "mitmSudoEncrypted"];
const ALLOWED_SETTING_KEYS = new Set(WRITABLE_SETTING_KEYS);

async function changePassword(patch) {
  const { password } = await getSettings();
  if (password && !patch.currentPassword) {
    return { status: 400, error: "Current password required" };
  }
  // On first use, accept only an absent or empty current password.
  if (password ? !(await bcrypt.compare(patch.currentPassword, password)) : patch.currentPassword) {
    return { status: 401, error: "Invalid current password" };
  }
  patch.password = await bcrypt.hash(patch.newPassword, 10);
  delete patch.newPassword;
  delete patch.currentPassword;
}

function webhookUrl(value, stored) {
  if (typeof value === "string" && value.trim()) return value.trim();
  return typeof stored === "string" ? stored : "";
}

function mergeBudgetAlerts(value, current) {
  const patch = value && typeof value === "object" ? value : {};
  return {
    discordEnabled: "discordEnabled" in patch ? !!patch.discordEnabled : !!current.discordEnabled,
    n8nEnabled: "n8nEnabled" in patch ? !!patch.n8nEnabled : !!current.n8nEnabled,
    weeklyDigestEnabled: "weeklyDigestEnabled" in patch ? !!patch.weeklyDigestEnabled : !!current.weeklyDigestEnabled,
    discordWebhookUrl: webhookUrl(patch.discordWebhookUrl, current.discordWebhookUrl),
    n8nWebhookUrl: webhookUrl(patch.n8nWebhookUrl, current.n8nWebhookUrl),
  };
}

// The store replaces top-level fields. Only these nested settings have explicit
// partial-update rules. Read one snapshot after any password verification.
async function mergeNestedSettings(patch) {
  const has = (key) => Object.hasOwn(patch, key);
  if (!has("budgetAlerts") && !has("webhooks") && !has("notify") && !has("logRetention")) return;
  const current = await getSettings();
  if (has("budgetAlerts")) {
    patch.budgetAlerts = mergeBudgetAlerts(patch.budgetAlerts, current.budgetAlerts || {});
  }
  if (has("webhooks") || has("notify")) {
    const merged = mergeNotificationPatch(current, patch);
    if (!merged.ok) return merged.error;
    if (Object.hasOwn(merged, "webhooks")) patch.webhooks = merged.webhooks;
    if (Object.hasOwn(merged, "notify")) patch.notify = merged.notify;
  }
  if (has("logRetention")) {
    // Missing limits must retain their stored values, since these govern deletion.
    const resolved = resolveLogRetention(patch.logRetention, current.logRetention);
    if (!resolved.ok) return resolved.error;
    patch.logRetention = resolved.value;
  }
}

/** Validate a request-owned JSON object before any settings are written. */
export async function prepareSettingsPatch(patch) {
  if (!patch || typeof patch !== "object" || Array.isArray(patch)) {
    return { status: 400, error: "Settings patch must be an object" };
  }
  // Strip caller-provided credentials before deriving an allowed password hash.
  for (const key of PROTECTED_SETTING_KEYS) delete patch[key];
  if (patch.newPassword) {
    const denied = await changePassword(patch);
    if (denied) return denied;
  }
  if (!patch.oidcClientSecret || !String(patch.oidcClientSecret).trim()) {
    delete patch.oidcClientSecret;
  }
  const error = await mergeNestedSettings(patch);
  if (error) return { status: 400, error };

  if (Object.hasOwn(patch, "logTheme")) {
    const value = String(patch.logTheme ?? "").trim().toLowerCase();
    if (value !== "themed" && value !== "plain") {
      return { status: 400, error: "logTheme must be 'themed' or 'plain'" };
    }
    patch.logTheme = value;
  }
  if (Object.hasOwn(patch, "userInjectors")) {
    const reason = validateUserInjectors(patch.userInjectors);
    if (reason) return { status: 400, error: reason };
  }

  // Run the allowlist last so internal transformations cannot introduce an
  // undeclared setting, even when the caller did not supply it directly.
  const droppedKeys = Object.keys(patch).filter((key) => !ALLOWED_SETTING_KEYS.has(key));
  if (droppedKeys.length) {
    log.warn("SETTINGS", `[settings] ignoring non-settings keys: ${droppedKeys.join(", ")}`);
    for (const key of droppedKeys) delete patch[key];
  }
  return { patch };
}
