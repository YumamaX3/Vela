import { NextResponse } from "next/server";
import { WEBHOOK_EVENTS, normalizeWebhookEvents } from "@/lib/webhooks.js";

function present(value) {
  return typeof value === "string" && !!value.trim();
}

/** Both endpoints use the same secret-free configuration flags. GET also
 * includes the environment-derived feature flags. */
export function settingsResponse(settings, { includeRuntime = false } = {}) {
  const { password, oidcClientSecret, mitmSudoEncrypted: _mitmSudoEncrypted, ...result } = settings;
  result.hasPassword = !!password;
  result.oidcConfigured = !!(result.oidcIssuerUrl && result.oidcClientId && oidcClientSecret);

  const { budgetAlerts, webhooks, notify } = settings;
  if (budgetAlerts) {
    result.budgetAlerts = {
      discordEnabled: !!budgetAlerts.discordEnabled,
      n8nEnabled: !!budgetAlerts.n8nEnabled,
      weeklyDigestEnabled: !!budgetAlerts.weeklyDigestEnabled,
      hasDiscordWebhook: present(budgetAlerts.discordWebhookUrl),
      hasN8nWebhook: present(budgetAlerts.n8nWebhookUrl),
    };
  }
  if (webhooks) {
    result.webhooks = {
      webhookEvents: normalizeWebhookEvents(webhooks.webhookEvents),
      hasWebhookUrl: present(webhooks.webhookUrl),
      hasWebhookSecret: present(webhooks.webhookSecret),
      eventOptions: WEBHOOK_EVENTS,
    };
  }
  if (notify) {
    result.notify = {
      telegramEnabled: !!notify.telegramEnabled,
      telegramChatId: typeof notify.telegramChatId === "string" ? notify.telegramChatId : "",
      hasTelegramBotToken: present(notify.telegramBotToken),
    };
  }
  if (includeRuntime) {
    result.enableRequestLogs = process.env.ENABLE_REQUEST_LOGS === "true";
    result.enableTranslator = process.env.ENABLE_TRANSLATOR === "true";
  }
  return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
}
