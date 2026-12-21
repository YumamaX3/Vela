"use client";
// EndpointShore — the five separated endpoint pages' common body (sealed plan
// §3.1 · W3).
//
// WHY IT EXISTS: separating the console into five routes means five pages each
// need the same three things around their subject — the masthead, the store's
// error banner, and the loading skeleton — and the console used to carry those
// once, in EndpointPageClient. Copying them five times would be five chances
// to drift (one page gains the retry link, another loses it), which is the same
// argument the house already made for ProxyShore and for bulk-health. So the
// surround lives here and each page supplies only its title, its subtitle, its
// icon and its subject.
//
// WHAT IT DELIBERATELY DOES NOT DO:
//   · It does not own the posture census. The hub owns the census; a shore may
//     show it, but that is the shore's decision, not the frame's.
//   · It does not gate the room. A failed load shows the banner ABOVE the
//     subject — the room still renders, still links onward, and its empty
//     states explain what is missing. A page that renders nothing on error is a
//     page that has vanished, and the navigation promises the door opens.
import Link from "next/link";
import { translate } from "@/i18n/runtime";
import { CardSkeleton } from "@/shared/components";
import PageShell from "@/shared/components/layouts/PageShell";
import { ENDPOINT_LENSES, doorBySlug } from "../lib/endpointDoors";
import styles from "./Endpoint.module.css";

const overview = doorBySlug("hub");
const sections = [overview, ...ENDPOINT_LENSES];

export default function EndpointShore({ section, actions, error, onRetry, loading, children }) {
  const current = doorBySlug(section);
  return (
    <PageShell
      title={translate(current === overview ? "Endpoint & Key" : current.label)}
      subtitle={translate(current.blurb)}
      icon={current.icon}
      actions={actions}
      bodyClassName="flex flex-col gap-4"
      className={styles.console}
    >
      {current !== overview && (
        <nav className={styles.sections} aria-label={translate("Endpoint sections")}>
          {sections.map((item) => (
            <Link key={item.slug} href={item.href} aria-current={item === current ? "page" : undefined}>
              <span className="material-symbols-outlined text-lg" aria-hidden="true">{item.icon}</span>
              {translate(item === overview ? "Overview" : item.label)}
            </Link>
          ))}
        </nav>
      )}
      {error ? (
        <div role="alert" className="flex flex-wrap items-center gap-2 rounded-[12px] border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-700 dark:text-red-300">
          <span>{error}</span>
          {onRetry ? (
            <button
              type="button"
              onClick={onRetry}
              className="font-medium underline decoration-dotted underline-offset-2"
            >
              {translate("Retry")}
            </button>
          ) : null}
        </div>
      ) : null}

      {loading ? <CardSkeleton /> : children}
    </PageShell>
  );
}
