export default {
  id: "free-pi",
  priority: 88,
  alias: "fp",
  display: {
    name: "Free-Pi",
    icon: "auto_awesome",
    color: "#7C3AED",
    textIcon: "FP",
    website: "https://freepi.ai",
    notice: {
      text: "Sign in with a free-pi account and record consent before the first poll. The client version is resolved live from api.freepi.ai/client-version.",
    },
  },
  category: "freeTier",
  authType: "oauth",
  serviceKinds: ["llm"],
  transport: {
    baseUrl: "https://api.freepi.ai/v1/chat/completions",
    format: "openai",
    auth: {
      oauth: {
        header: "Authorization",
        scheme: "bearer",
      },
    },
  },
  models: [
    { id: "deepseek/deepseek-v4-flash", name: "DeepSeek V4 Flash (Free-Pi)" },
  ],
};
