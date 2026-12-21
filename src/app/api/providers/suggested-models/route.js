import { NextResponse } from "next/server";
import { fetchPublic } from "@/shared/utils/ssrfGuard";
import { FILTERS } from "./filters.js";

export const dynamic = "force-dynamic";

// The `?url=` is caller-supplied and this route rides the read arm, which passes
// without a credential wherever requireLogin is off — so an unguarded fetch here
// is an anonymous SSRF into the metadata endpoint, loopback, or any internal host.
// fetchPublic validates the first hop and every redirect, DNS included.
export async function GET(request) {
  const { searchParams } = new URL(request.url);
  const url = searchParams.get("url");
  const type = searchParams.get("type");

  if (!url || !type) {
    return NextResponse.json({ error: "Missing url or type" }, { status: 400 });
  }

  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return NextResponse.json({ error: "Invalid url" }, { status: 400 });
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return NextResponse.json({ error: "url must be http or https" }, { status: 400 });
  }

  const filter = FILTERS[type];
  if (!filter) {
    return NextResponse.json({ error: "Unknown filter type" }, { status: 400 });
  }

  try {
    const res = await fetchPublic(url);
    if (!res.ok) {
      return NextResponse.json({ data: [] });
    }
    const json = await res.json();
    const raw = json.data ?? json.models ?? json;
    const data = filter(Array.isArray(raw) ? raw : []);
    return NextResponse.json({ data });
  } catch (err) {
    // A refused target is a real answer, not "no models" — the guard's refusals
    // all begin "Blocked URL". Anything else (DNS failure, TLS, a timeout) stays
    // the empty list the picker has always read as "nothing to suggest".
    if (String(err?.message || err).startsWith("Blocked URL")) {
      return NextResponse.json({ error: "url must point at a public host" }, { status: 400 });
    }
    return NextResponse.json({ data: [] });
  }
}
