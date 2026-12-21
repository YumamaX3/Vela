import { gzipSync } from "node:zlib";
import { NextResponse } from "next/server";
import { exportDb, getSettings, importDb } from "@/lib/localDb";
import { exportBackup } from "@/lib/db/repos/backupRepo";
import { projectPayloadToSections, normalizeBackupScope } from "@/lib/db/repos/backupSecurity.js";
import { applyOutboundProxyEnv } from "@/lib/network/outboundProxy";
import { verifyDashboardPassword } from "@/lib/auth/dashboardSession";
import { authorizeMaintenance } from "@/lib/maintenanceAuth.js";
import * as log from "@/sse/utils/logger.js";
import { sectionError, restoreOptions } from "./_lib/backupSelection.js";
import { readRestoreRequest } from "./_lib/readRestoreRequest.js";

async function scopedExport(params) {
  const rawScope = params.get("scope");
  let scope = null;
  if (rawScope) {
    try {
      scope = normalizeBackupScope(JSON.parse(rawScope));
    } catch (err) {
      return NextResponse.json({ error: `Invalid scope: ${err.message}` }, { status: 400 });
    }
  }
  const artifact = await exportBackup({ scope, persistDefault: params.get("persistDefault") === "1" });
  if (params.get("preview") === "1") {
    return NextResponse.json({ preview: true, ...artifact.manifest });
  }
  return NextResponse.json(artifact);
}

export async function GET(request) {
  try {
    const denied = await authorizeMaintenance(request);
    if (denied) return denied;
    const { searchParams } = new URL(request.url);
    if (searchParams.has("scope") || searchParams.get("preview") === "1") {
      return await scopedExport(searchParams);
    }

    const raw = searchParams.get("sections") || "";
    const sections = [...new Set(raw.split(",").map((s) => s.trim()).filter(Boolean))];
    const error = sectionError(sections);
    if (error) return NextResponse.json({ error }, { status: 400 });

    // All plaintext exports (including gzip) must redact credentials before
    // projecting any selection. An empty selection keeps the entire database.
    const payload = await exportDb({ redact: true });
    const selected = sections.length ? await projectPayloadToSections(payload, sections) : payload;
    if (searchParams.get("format") === "gzip") {
      return new Response(gzipSync(Buffer.from(JSON.stringify(selected), "utf8")), {
        headers: {
          "Content-Type": "application/gzip",
          "Content-Disposition": 'attachment; filename="vela-export.json.gz"',
        },
      });
    }
    return NextResponse.json(selected);
  } catch (error) {
    log.info("SETTINGS", "Error exporting database:", error?.message ?? error);
    return NextResponse.json({ error: "Failed to export database" }, { status: 500 });
  }
}

export async function POST(request) {
  try {
    const upload = await readRestoreRequest(request);
    if (upload.error) return NextResponse.json({ error: upload.error }, { status: 413 });
    // Unlike maintenance, a non-CLI restore requires the password in the body.
    if (!request.headers.get("x-vela-cli-token") && !(await verifyDashboardPassword(upload.password))) {
      return NextResponse.json({ error: "Invalid password" }, { status: 401 });
    }
    const { options, error } = restoreOptions(upload.selection);
    if (error) return NextResponse.json({ error }, { status: 400 });
    const result = await importDb(upload.payload, options);
    if (options.dryRun) {
      return NextResponse.json({ success: true, dryRun: true, plan: result.plan, _meta: result._meta });
    }

    try {
      applyOutboundProxyEnv(await getSettings());
    } catch (err) {
      log.warn("SETTINGS", "[DatabaseImport] Failed to re-apply outbound proxy env:", err?.message ?? err);
    }
    return NextResponse.json({
      success: true,
      appliedSections: result.appliedSections ?? null,
      appliedRows: result.appliedRows ?? null,
      scope: result.scope ?? null,
    });
  } catch (error) {
    log.info("SETTINGS", "Error importing database:", error?.message ?? error);
    const overBound = String(error?.message || "").includes("restore bound");
    return NextResponse.json(
      { error: error?.message || "Failed to import database" },
      { status: overBound ? 413 : 400 }
    );
  }
}
