"use client";
// EndpointModalsHost — the ceremonies' one mount point, above every shore.
//
// WHY IT EXISTS: the modals used to be mounted by the page client, so a tab
// switch kept them alive (the same component stayed mounted). The separation
// gives every shore its own route — a route change UNMOUNTS the page — so a
// modal opened on Keys would be stranded by a walk to Access unless the modals
// live above the routes. This host is mounted once by `layout.js` under the
// provider, so a dialog opened on one shore survives a walk to another (the
// never-strand law the old shell enforced, now across routes).
//
import dynamic from "next/dynamic";
import { useEndpoint } from "../EndpointProvider";

const EndpointModals = dynamic(() => import("./modals/EndpointModals"));

export default function EndpointModalsHost() {
  const c = useEndpoint();
  if (!(c.showAddModal || c.createdKey || c.editingKey || c.scopePickerFor ||
    c.showEnableTunnelModal || c.showDisableTunnelModal || c.showTsModal ||
    c.showDisableTsModal || c.confirmState)) return null;
  return <EndpointModals c={c} />;
}
