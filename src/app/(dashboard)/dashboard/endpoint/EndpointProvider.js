"use client";
import { createContext, useContext } from "react";
import { useEndpointFacade } from "./hooks/useEndpointFacade";

// One set of usage reads, visibility listeners and tunnel probes serves the
// current route and its dialogs, including when navigating between sections.
const EndpointContext = createContext(null);

export function useEndpoint() {
  const endpoint = useContext(EndpointContext);
  if (!endpoint) throw new Error("useEndpoint requires the endpoint layout");
  return endpoint;
}

export default function EndpointProvider({ children }) {
  const endpoint = useEndpointFacade();
  return <EndpointContext.Provider value={endpoint}>{children}</EndpointContext.Provider>;
}
