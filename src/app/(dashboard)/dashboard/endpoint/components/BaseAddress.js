"use client";

import { translate } from "@/i18n/runtime";
import { Button } from "@/shared/components";
import { useEndpoint } from "../EndpointProvider";
import styles from "./Endpoint.module.css";

// The hub, access page and diagnostics always copy the same client-facing URL.
export default function BaseAddress() {
  const { baseUrl, copied, copy } = useEndpoint();
  const complete = copied === "local_url";
  return (
    <div className={styles.address}>
      <div className="min-w-0">
        <h2 className="text-xs font-medium text-text-muted">{translate("API Endpoint")}</h2>
        <code className="mt-1 block select-all break-all text-sm font-medium sm:text-base">{baseUrl}</code>
      </div>
      <Button
        icon={complete ? "check" : "content_copy"}
        disabled={baseUrl === "/v1"}
        onClick={() => copy(baseUrl, "local_url")}
        className="shrink-0"
        aria-live="polite"
      >
        {translate(complete ? "Copied" : "Copy URL")}
      </Button>
    </div>
  );
}
