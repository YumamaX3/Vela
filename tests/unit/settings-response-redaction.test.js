import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let dataDir;

beforeEach(() => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "vela-settings-response-"));
  vi.stubEnv("DATA_DIR", dataDir);
  delete global._dbAdapter;
  vi.resetModules();
});

afterEach(async () => {
  await global._dbAdapter?.close?.();
  delete global._dbAdapter;
  vi.resetModules();
  vi.unstubAllEnvs();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

describe("Settings HTTP response", () => {
  it("returns configuration flags for stored credentials in both GET and PATCH", async () => {
    const { updateSettings, getSettings } = await import("@/lib/localDb");
    const { GET, PATCH } = await import("@/app/api/settings/route.js");
    const budgetAlerts = {
      discordEnabled: true,
      discordWebhookUrl: "https://discord.example/webhook/discord-fixture-secret",
      n8nEnabled: true,
      n8nWebhookUrl: "https://n8n.example/webhook/n8n-fixture-secret",
    };
    const webhooks = {
      webhookUrl: "https://webhook.example?token=webhook-fixture-secret",
      webhookSecret: "hmac-fixture-secret",
    };
    await updateSettings({
      budgetAlerts,
      webhooks,
      notify: { telegramEnabled: true, telegramChatId: "channel", telegramBotToken: "bot-fixture-secret" },
      oidcIssuerUrl: "https://login.example",
      oidcClientId: "vela",
      oidcClientSecret: "oidc-fixture-secret",
      mitmSudoEncrypted: "sudo-fixture-secret",
    });

    const request = new Request("http://localhost/api/settings", {
      method: "PATCH",
      body: JSON.stringify({ logTheme: "plain" }),
    });
    for (const response of [await GET(), await PATCH(request)]) {
      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toBe("no-store");
      const text = await response.text();
      expect(text).not.toContain("fixture-secret");
      expect(JSON.parse(text)).toMatchObject({
        oidcConfigured: true,
        budgetAlerts: { discordEnabled: true, n8nEnabled: true, hasDiscordWebhook: true, hasN8nWebhook: true },
        webhooks: { hasWebhookUrl: true, hasWebhookSecret: true },
        notify: { telegramEnabled: true, telegramChatId: "channel", hasTelegramBotToken: true },
      });
    }
    expect(await getSettings()).toMatchObject({ logTheme: "plain", budgetAlerts, webhooks });
  });
});
