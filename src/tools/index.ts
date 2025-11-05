export { orchestratorTools } from './orchestratorTools.js';
export { orchestratorExecutionTools } from './orchestratorExecutionTools.js';
export { agentConfigTools } from './management/agentConfigTools.js';
export { availableModelTools } from './management/availableModelTools.js';
export { aiCallTools } from './management/aiCallTools.js';
export { testTools } from './testTools.js';

// Combined tools object for easy access
import { orchestratorTools } from './orchestratorTools.js';
import { orchestratorExecutionTools } from './orchestratorExecutionTools.js';
import { agentConfigTools } from './management/agentConfigTools.js';
import { availableModelTools } from './management/availableModelTools.js';
import { aiCallTools } from './management/aiCallTools.js';
import { testTools } from './testTools.js';

export const allTools = {
  ...orchestratorTools,
  ...orchestratorExecutionTools,
  ...agentConfigTools,
  ...availableModelTools,
  ...aiCallTools,
  ...testTools,
};

