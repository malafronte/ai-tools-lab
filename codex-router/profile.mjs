// Profili di esempio. Scegli soltanto i servizi disponibili sul tuo account.
export const profiles = {
  openrouter: ["deepseek-flash-latest","deepseek-v4.1-flash-1214","deepseek-pro-latest","deepseek-v4-pro-0813"],
  deepseek: ["deepseek-v4-pro", "deepseek-v4.1-flash"],
  "zai-coding": ["glm-5.3", "glm-5.3-flash", "glm-5.4"],
  "github-copilot": ["mai-code-2", "mai-code-2-flash", "gpt-6-luna", "gpt-5.6-luna", "mai-code-1.1-flash"],
};

function entry(provider, id, label, size, compact, priority, efforts, options = {}) {
  const gatewayModel = (provider + "-" + id).replaceAll(".", "-");
  return {
    slug: provider + "/" + id, provider, gatewayModel, upstreamModel: id,
    listed: true, displayName: label, description: label + " via " + provider,
    compHash: gatewayModel + "-lab-v1", priority, contextWindow: size, autoCompact: compact,
    defaultEffort: "high", reasoningLevels: efforts.map(effort => ({ effort, description: effort + " reasoning" })),
    inputModalities: ["text", "image"], searchTool: { mode: "standalone" }, ...options,
  };
}

const levels = ["low", "high", "max"];
export const extraModels = [
  entry("openrouter", profiles.openrouter[0], "DeepSeek Flash Latest (OpenRouter)", 1048576, 900000, 74, levels,
    { upstreamModel: "~deepseek/deepseek-flash-latest", requestProfile: "auto-tool-choice" }),
  entry("openrouter", profiles.openrouter[1], "DeepSeek V4.1 Flash 1214 (OpenRouter)", 1048576, 900000, 75, levels,
    { upstreamModel: "deepseek/deepseek-v4.1-flash-1214", requestProfile: "auto-tool-choice" }),
  entry("openrouter", profiles.openrouter[2], "DeepSeek Pro Latest (OpenRouter)", 1048576, 900000, 76, levels,
    { upstreamModel: "~deepseek/deepseek-pro-latest", requestProfile: "auto-tool-choice", inputModalities: ["text"] }),
  entry("openrouter", profiles.openrouter[3], "DeepSeek V4 Pro 0813 (OpenRouter)", 1048576, 900000, 77, levels,
    { upstreamModel: "deepseek/deepseek-v4-pro-0813", requestProfile: "auto-tool-choice", inputModalities: ["text"] }),
  entry("zai-coding", "glm-5.4", "GLM-5.4 (Coding Plan)", 1000000, 500000, 9, levels,
    { requestProfile: "glm-thinking", defaultEffort: "max", behaviorTemplate: "gpt-5.6-sol", instructionOverlay: "efficient-agentic-v2" }),
  ...profiles["github-copilot"].map((id, i) => {
    const size = [1050000, 1050000, 1000000, 1050000, 256000][i];
    const efforts = ["low", "medium", "high", "xhigh", "max"].slice(0, i === 4 ? 3 : 5);
    return entry("github-copilot", id, id + " (GitHub Copilot)", size, size * 0.85, 100 + i, efforts);
  }),
];
