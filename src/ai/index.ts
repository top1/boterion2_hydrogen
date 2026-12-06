export { extractFirstJsonObject, type JsonExtractResult } from "./json-extract";

export {
  LlmClientError,
  MockLlmClient,
  OpenAiCompatibleClient,
  createLlmClientFromEnv,
  resolveLlmEnvConfig,
  type LlmClient,
  type LlmEnvConfig,
  type LlmEnvOverrides,
  type MockLlmClientOptions,
  type MockLlmMode,
  type MockPromptCall,
  type MockPromptContext,
  type MockScriptedResponse,
  type OpenAiCompatibleClientOptions,
} from "./llm-client";

export {
  MAX_COMPILE_ATTEMPTS,
  compileBotScript,
  type CompileBotScriptParams,
  type CompileResult,
  type RepairAttemptEntry,
  type ScriptValidationResult,
  type ValidationResult,
} from "./script-compiler";

export {
  buildFallbackMorningReport,
  generateMorningReport,
  type GenerateMorningReportParams,
} from "./morning-reporter";
