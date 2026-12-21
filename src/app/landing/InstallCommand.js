"use client";
import { useCopyToClipboard } from "@/shared/hooks/useCopyToClipboard";
import styles from "./landing.module.css";

export default function InstallCommand() {
  const { copied, copy } = useCopyToClipboard();
  return <div className={styles.install}><code>npm install -g vela</code><button type="button" onClick={() => copy("npm install -g vela", "install")}>{copied === "install" ? "Copied" : "Copy"}</button></div>;
}
