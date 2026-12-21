import { IMPORT_SECTIONS, normalizeBackupScope } from "@/lib/db/repos/backupSecurity.js";

// The section vocabulary is identical for exports and restores. Never silently
// broaden or narrow the selection when a name is misspelled.
export function sectionError(sections) {
  const unknown = [...new Set(sections)].filter((section) => !IMPORT_SECTIONS.includes(section));
  if (unknown.length) {
    return `Unknown section(s): ${unknown.join(", ")} — valid sections: ${IMPORT_SECTIONS.join(", ")}`;
  }
}

/** Restore validation happens after password verification. importDb remains
 * responsible for size and shape limits, secret quarantine and scope matching. */
export function restoreOptions({ adoptSecrets, sections, dryRun, scope }) {
  if (adoptSecrets !== undefined && typeof adoptSecrets !== "boolean") {
    return { error: "adoptSecrets must be a boolean" };
  }
  if (sections != null) {
    if (!Array.isArray(sections) || sections.some((section) => typeof section !== "string")) {
      return { error: "sections must be an array of section names" };
    }
    const error = sectionError(sections);
    if (error) return { error };
  }
  if (dryRun !== undefined && typeof dryRun !== "boolean") {
    return { error: "dryRun must be a boolean" };
  }
  return {
    options: {
      adoptSecrets: adoptSecrets === true,
      sections: sections ?? null,
      dryRun: dryRun === true,
      scope: scope == null ? null : normalizeBackupScope(scope),
    },
  };
}
