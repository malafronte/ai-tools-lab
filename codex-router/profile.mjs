// Profili di esempio. Scegli soltanto i servizi disponibili sul tuo account.
export const profiles = {
  openrouter: ["deepseek-flash-latest"],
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
  entry("zai-coding", "glm-5.4", "GLM-5.4 (Coding Plan)", 1000000, 500000, 9, levels,
    { requestProfile: "glm-thinking", defaultEffort: "max", behaviorTemplate: "gpt-5.6-sol", instructionOverlay: "efficient-agentic-v2" }),
  ...profiles["github-copilot"].map((id, i) => {
    const size = [1050000, 1050000, 1000000, 1050000, 256000][i];
    const efforts = ["low", "medium", "high", "xhigh", "max"].slice(0, i === 4 ? 3 : 5);
    return entry("github-copilot", id, id + " (GitHub Copilot)", size, size * 0.85, 100 + i, efforts);
  }),
];
