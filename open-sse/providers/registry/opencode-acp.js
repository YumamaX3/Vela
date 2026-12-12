export default {
  id: "opencode-acp",
  priority: 41,
  alias: "ocacp",
  display: {
    name: "OpenCode CLI (ACP)",
    icon: "terminal",
    color: "#E87040",
    textIcon: "OC",
    website: "https://opencode.ai",
    notice: {
      text: "Install the official OpenCode CLI (OPENCODE_PATH overrides the binary) and run opencode auth login for paid models, or use it unsigned for the free tier. The agent runs with its own tools denied, so it can only call the tools the request declared.",
    },
  },
  category: "freeTier",
  authType: "none",
  serviceKinds: ["llm"],
};
