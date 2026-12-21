import { NextResponse } from "next/server";
import { getSettings, updateSettings } from "@/lib/localDb";
import * as log from "@/sse/utils/logger.js";
import { prepareSettingsPatch } from "./_lib/settingsPatch.js";
import { applySettings } from "./_lib/applySettings.js";
import { settingsResponse } from "./_lib/settingsResponse.js";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET() {
  try {
    return settingsResponse(await getSettings(), { includeRuntime: true });
  } catch (error) {
    log.info("SETTINGS", "Error getting settings:", error?.message ?? error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function PATCH(request) {
  let body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  try {
    const { patch, error, status } = await prepareSettingsPatch(body);
    if (error) return NextResponse.json({ error }, { status });

    const settings = await updateSettings(patch);
    await applySettings(patch, settings);
    return settingsResponse(settings);
  } catch (error) {
    log.info("SETTINGS", "Error updating settings:", error?.message ?? error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
