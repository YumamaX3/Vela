export default {
  id: "helbi",
  priority: 90,
  alias: "helbi",
  uiAlias: "helbi",
  display: {
    name: "Helbi",
    icon: "bolt",
    color: "#E5336F",
    textIcon: "HB",
    website: "https://helbi.id",
    notice: {
      text: "OpenAI-compatible aggregator from Helbi. One API key reaches every model, billed per-token. Model ids are fetched live from the provider because its /v1/models endpoint requires the key.",
      apiKeyUrl: "https://helbi.id",
    },
  },
  category: "apikey",
  authType: "apikey",
  authModes: ["apikey"],
  transport: {
    baseUrl: "https://api.helbi.id/v1/chat/completions",
    validateUrl: "https://api.helbi.id/v1/models",
  },
  modelsFetcher: { url: "https://api.helbi.id/v1/models", type: "openai" },
  passthroughModels: true,
  serviceKinds: ["llm"],
  models: [],
};
