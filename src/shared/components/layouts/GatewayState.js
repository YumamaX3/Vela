"use client";

import { createContext, useContext, useEffect, useState } from "react";
import useNavPulse from "@/shared/hooks/useNavPulse";
import { usePageVisible } from "@/shared/hooks/usePageVisible";

const GatewayContext = createContext(null);
export const useGatewayState = () => useContext(GatewayContext);

// The desktop rail and the mobile drawer stay mounted for keyboard support.
// Own their reads here so both views and the header see the same snapshot.
export default function GatewayState({ children }) {
  const { pulse } = useNavPulse();
  const visible = usePageVisible();
  const [profile, setProfile] = useState(null);
  const [enableTranslator, setEnableTranslator] = useState(false);
  const [version, setVersion] = useState(null);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function read(path, apply) {
      try {
        const response = await fetch(path, { cache: "no-store", signal });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const data = await response.json();
        if (!signal.aborted) apply(data);
      } catch (error) {
        if (!signal.aborted) console.warn(`Navigation could not load ${path}`, error);
      }
    }
    read("/api/auth/status", setProfile);
    read("/api/settings", (data) => setEnableTranslator(Boolean(data.enableTranslator)));
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!visible) return;
    const controller = new AbortController();
    const { signal } = controller;
    let timer;
    async function check() {
      try {
        const response = await fetch("/api/version", { cache: "no-store", signal });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const data = await response.json();
        if (signal.aborted) return;
        setVersion(data);
        timer = setTimeout(check, 6 * 60 * 60 * 1000);
      } catch {
        if (signal.aborted) return;
        setVersion({ offline: true });
        timer = setTimeout(check, 30000);
      }
    }
    check();
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [visible]);

  return (
    <GatewayContext.Provider value={{ pulse, profile, enableTranslator, version }}>
      {children}
    </GatewayContext.Provider>
  );
}
