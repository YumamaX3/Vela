export default {
  id: "openadapter",
  alias: "oad",
  uiAlias: "oad",
  display: {
    name: "OpenAdapter",
    icon: "hub",
    color: "#8B5CF6",
    textIcon: "OA",
    website: "https://openadapter.dev",
    notice: { apiKeyUrl: "https://dashboard.openadapter.in" },
  },
  category: "freeTier",
  authType: "apikey",
  authModes: ["apikey"],
  transport: {
    baseUrl: "https://api.openadapter.in/v1/chat/completions",
  },
  serviceKinds: ["llm"],
  models: [
    { id: "glm-4.7", name: "glm-4.7" },
    { id: "deepseek/deepseek-chat", name: "deepseek/deepseek-chat" },
    { id: "qwen/qwen-2.5-72b-instruct", name: "qwen/qwen-2.5-72b-instruct" },
    { id: "meta-llama/llama-3.3-70b-instruct", name: "meta-llama/llama-3.3-70b-instruct" },
  ],
};
