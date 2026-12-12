export default {
  id: "megaseek",
  alias: "megaseek",
  uiAlias: "megaseek",
  display: {
    name: "MegaSeek",
    icon: "search",
    color: "#2563EB",
    textIcon: "MS",
    website: "https://megaseek.dev",
    notice: { apiKeyUrl: "https://megaseek.dev/docs" },
  },
  category: "apikey",
  authType: "apikey",
  authModes: ["apikey"],
  transport: {
    baseUrl: "https://api.megaseek.dev/v1/chat/completions",
  },
  passthroughModels: true,
  serviceKinds: ["llm"],
  models: [],
};
