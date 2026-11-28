// Log Pipeline v2 · W3 — GET /api/logs/attempts
//
// The failed-request dashboard's door: the newest durable request-attempt
// rows, newest-first, read from the W2 ledger seam. `?limit=` (default 100,
// capped 500) sizes the window; `?status=FAILED` narrows that window to rows
// whose stored label begins with the requested class ("FAILED 502" matches
// "FAILED" without the caller guessing the code).
//
// THE DOOR'S POSTURE: `/api/logs` is already in dashboardGuard's
// ALWAYS_PROTECTED roster, so this whole prefix requires a JWT regardless of
// requireLogin. Nothing is re-declared here; adding a second auth branch would
// only create a path the roster does not cover (the sibling /events door's law).
import { NextResponse } from "next/server";
import { getRecentAttempts } from "@/lib/db/repos/usageRepo.js";
import * as log from "@/sse/utils/logger.js";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const DEFAULT_LIMIT = 100;
const MAX_LIMIT = 500;

export async function GET(request) {
  try {
    const { searchParams } = new URL(request.url);

    const rawLimit = Number(searchParams.get("limit"));
    const limit = Number.isFinite(rawLimit) && rawLimit > 0
      ? Math.min(Math.floor(rawLimit), MAX_LIMIT)
      : DEFAULT_LIMIT;

    const rows = await getRecentAttempts(limit);

    const status = searchParams.get("status");
    const filtered = status
      ? rows.filter((r) => typeof r.status === "string" && r.status.startsWith(status))
      : rows;

    return NextResponse.json({ rows: filtered, limit });
  } catch (error) {
    log.error("LOGS", "logs/attempts failed:", (error?.message ?? error));
    return NextResponse.json({ error: "Failed to read request attempts" }, { status: 500 });
  }
}
