import { gunzipSync } from "node:zlib";

const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;
const MAX_OUTPUT_BYTES = 2 * 1024 * 1024 * 1024;

/** A backup can be bare JSON or a scoped artifact, with either transport. */
export async function readRestoreRequest(request) {
  let body;
  const contentType = request.headers.get("content-type") || "";
  if (contentType.includes("application/gzip")) {
    const raw = Buffer.from(await request.arrayBuffer());
    if (raw.length > MAX_UPLOAD_BYTES) return { error: "Upload exceeds 25 MiB cap" };
    const text = gunzipSync(raw, { maxOutputLength: MAX_OUTPUT_BYTES }).toString("utf8");
    body = JSON.parse(text);
  } else {
    body = await request.json();
  }

  const { password, adoptSecrets, sections, dryRun, scope, ...data } = body;
  const artifact = data.velaBackup === true && data.payload && typeof data.payload === "object";
  return {
    password,
    payload: artifact ? { ...data.payload } : data,
    selection: {
      adoptSecrets,
      sections,
      dryRun,
      scope: scope ?? (artifact ? data.manifest?.scope : null),
    },
  };
}
