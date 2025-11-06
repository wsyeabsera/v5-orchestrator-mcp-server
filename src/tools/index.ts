export { orchestratorTools } from './orchestratorTools.js';
export { orchestratorExecutionTools } from './orchestratorExecutionTools.js';
export { agentConfigTools } from './management/agentConfigTools.js';
export { availableModelTools } from './management/availableModelTools.js';
export { aiCallTools } from './management/aiCallTools.js';
export { testTools } from './testTools.js';
export { confidenceTools } from './confidenceTools.js';
export { performanceTools } from './performanceTools.js';
export { searchTools } from './searchTools.js';
export { patternTools } from './patternTools.js';
export { memoryTools } from './memoryTools.js';
export { intelligenceTools } from './intelligenceTools.js';
export { testPromptTools } from './testPromptTools.js';
export { testSuiteTools } from './testSuiteTools.js';
export { testExecutionTools } from './testExecutionTools.js';

// Combined tools object for easy access
import { orchestratorTools } from './orchestratorTools.js';
import { orchestratorExecutionTools } from './orchestratorExecutionTools.js';
import { agentConfigTools } from './management/agentConfigTools.js';
import { availableModelTools } from './management/availableModelTools.js';
import { aiCallTools } from './management/aiCallTools.js';
import { testTools } from './testTools.js';
import { confidenceTools } from './confidenceTools.js';
import { performanceTools } from './performanceTools.js';
import { searchTools } from './searchTools.js';
import { patternTools } from './patternTools.js';
import { memoryTools } from './memoryTools.js';
import { intelligenceTools } from './intelligenceTools.js';
import { testPromptTools } from './testPromptTools.js';
import { testSuiteTools } from './testSuiteTools.js';
import { testExecutionTools } from './testExecutionTools.js';

export const allTools = {
  ...orchestratorTools,
  ...orchestratorExecutionTools,
  ...agentConfigTools,
  ...availableModelTools,
  ...aiCallTools,
  ...testTools,
  ...confidenceTools,
  ...performanceTools,
  ...searchTools,
  ...patternTools,
  ...memoryTools,
  ...intelligenceTools,
  ...testPromptTools,
  ...testSuiteTools,
  ...testExecutionTools,
};

