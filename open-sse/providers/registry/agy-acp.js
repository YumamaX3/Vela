export default {
  id: "agy-acp",
  priority: 42,
  alias: "agy-acp",
  uiAlias: "agy-acp",
  display: {
    name: "Antigravity CLI (ACP)",
    icon: "terminal",
    color: "#F59E0B",
    textIcon: "AG",
    website: "https://antigravity.google",
    notice: {
      text: "Install agy (AGY_PATH overrides the binary), then either reference an existing Antigravity OAuth connection or import a refresh token. Automating account rotation is not supported and may suspend the account. Use at your own risk.",
    },
  },
  category: "oauth",
  authType: "oauth",
  serviceKinds: ["llm"],
};
