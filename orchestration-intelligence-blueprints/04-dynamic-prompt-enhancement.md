# Dynamic Prompt Enhancement

## Overview

Generate optimized system prompts dynamically based on execution history, similar examples, and query context. This enables the orchestrator to adapt prompts to each query rather than using static prompts.

## Goals

- Enhance base prompts with context from similar executions
- Inject few-shot examples into prompts
- Use meta-prompting to generate enhanced prompts
- Adapt prompts to query type and complexity

## Dependencies

- 01-vector-embeddings-foundation.md
- 02-semantic-execution-search.md
- 03-few-shot-learning-system.md

## Implementation

### 1. Prompt Enhancement Service

Create `src/services/promptEnhancer.ts`:

```typescript
import { getSmartFewShotExamples, formatFewShotExamples } from './fewShotService.js';
import { findSimilarSuccessfulExecutions } from '../services/searchService.js';
import { callMcpTool } from '../utils/mcpClient.js';
import { config } from '../config.js';
import { logger } from '../utils/logger.js';

export interface PromptEnhancementOptions {
  includeFewShot?: boolean; // Include few-shot examples (default: true)
  includeContext?: boolean; // Include similar execution context (default: true)
  includePatterns?: boolean; // Include learned patterns (default: false)
  maxFewShotExamples?: number; // Max few-shot examples (default: 3)
  minSimilarity?: number; // Minimum similarity for examples (default: 0.7)
  useMetaPrompting?: boolean; // Use LLM to enhance prompt (default: true)
}

/**
 * Enhance a system prompt with context and examples
 */
export async function enhancePrompt(
  basePrompt: string,
  userQuery: string,
  orchestratorId: string,
  phase: 'thought' | 'plan' | 'execution' | 'summary',
  options: PromptEnhancementOptions = {}
): Promise<string> {
  try {
    logger.info(`[PromptEnhancer] Enhancing prompt for phase: ${phase}`);
    
    const {
      includeFewShot = true,
      includeContext = true,
      includePatterns = false,
      maxFewShotExamples = 3,
      minSimilarity = 0.7,
      useMetaPrompting = true,
    } = options;
    
    let enhancedPrompt = basePrompt;
    
    // Step 1: Add few-shot examples
    if (includeFewShot) {
      const fewShotContext = await getSmartFewShotExamples(
        userQuery,
        phase,
        orchestratorId,
        {
          minSimilarity,
          maxExamples: maxFewShotExamples,
          requireHighQuality: true,
        }
      );
      
      if (fewShotContext.examples.length > 0) {
        const examplesText = formatFewShotExamples(fewShotContext.examples, phase);
        enhancedPrompt += examplesText;
        
        logger.debug(`[PromptEnhancer] Added ${fewShotContext.examples.length} few-shot examples`);
      }
    }
    
    // Step 2: Add context from similar executions
    if (includeContext) {
      const similarExecutions = await findSimilarSuccessfulExecutions(
        userQuery,
        3,
        orchestratorId
      );
      
      if (similarExecutions.length > 0) {
        const contextText = `\n\n## Context from Similar Executions\n\n`;
        const contextDetails = similarExecutions.map((exec, index) => {
          return `**Similar Query ${index + 1}:** ${exec.execution.userQuery}\n` +
                 `- Status: ${exec.execution.status}\n` +
                 `- Similarity: ${(exec.similarity * 100).toFixed(1)}%\n` +
                 (exec.execution.results?.summary ? `- Summary: ${exec.execution.results.summary.substring(0, 200)}...\n` : '');
        }).join('\n');
        
        enhancedPrompt += contextText + contextDetails;
        logger.debug(`[PromptEnhancer] Added context from ${similarExecutions.length} similar executions`);
      }
    }
    
    // Step 3: Add learned patterns (if available)
    if (includePatterns) {
      // TODO: Integrate with pattern recognition system
      // const patterns = await getRelevantPatterns(userQuery, orchestratorId);
      // enhancedPrompt += formatPatterns(patterns);
    }
    
    // Step 4: Use meta-prompting to refine the enhanced prompt
    if (useMetaPrompting) {
      enhancedPrompt = await generateEnhancedPromptWithLLM(
        basePrompt,
        enhancedPrompt,
        userQuery,
        phase
      );
    }
    
    logger.info(`[PromptEnhancer] Enhanced prompt length: ${enhancedPrompt.length} characters`);
    return enhancedPrompt;
  } catch (error: any) {
    logger.error('[PromptEnhancer] Error enhancing prompt:', error);
    // Fallback to base prompt if enhancement fails
    return basePrompt;
  }
}

/**
 * Use LLM to generate enhanced prompt (meta-prompting)
 */
async function generateEnhancedPromptWithLLM(
  basePrompt: string,
  enhancedPrompt: string,
  userQuery: string,
  phase: string
): Promise<string> {
  try {
    const metaPrompt = `You are a prompt engineering expert. Given the following base prompt and enhanced context, generate an optimized system prompt for the ${phase} phase.

**Base System Prompt:**
${basePrompt}

**Enhanced Context (with examples and similar executions):**
${enhancedPrompt}

**Current User Query:**
${userQuery}

**Your Task:**
Generate an optimized system prompt that:
1. Preserves the core instructions from the base prompt
2. Effectively incorporates the few-shot examples
3. Leverages context from similar executions
4. Adapts to the specific user query
5. Maintains clarity and focus

**Optimized System Prompt:**`;

    // Use execute_ai_call tool to generate enhanced prompt
    // TODO: Get a default agent config for meta-prompting
    const agentConfigId = process.env.META_PROMPTING_AGENT_CONFIG_ID || '';
    
    if (!agentConfigId) {
      logger.warn('[PromptEnhancer] Meta-prompting agent config not found, skipping LLM enhancement');
      return enhancedPrompt;
    }
    
    const result = await callMcpTool(
      config.agentMcpServerUrl,
      'execute_ai_call',
      {
        agentConfigId,
        messages: [
          {
            role: 'user',
            content: metaPrompt,
          },
        ],
        temperature: 0.7,
        maxTokens: 2000,
      },
      { timeout: 10000 }
    );
    
    if (result.success && result.data) {
      const generatedPrompt = typeof result.data === 'string'
        ? result.data
        : result.data.content || result.data.text || JSON.stringify(result.data);
      
      logger.debug('[PromptEnhancer] Generated enhanced prompt via meta-prompting');
      return generatedPrompt;
    }
    
    // Fallback to enhanced prompt without LLM refinement
    logger.warn('[PromptEnhancer] Meta-prompting failed, using enhanced prompt without LLM refinement');
    return enhancedPrompt;
  } catch (error: any) {
    logger.error('[PromptEnhancer] Error in meta-prompting:', error);
    return enhancedPrompt;
  }
}

/**
 * Get base prompt for a phase (from agent config or default)
 */
export async function getBasePrompt(
  agentConfigId: string,
  phase: 'thought' | 'plan' | 'execution' | 'summary'
): Promise<string> {
  try {
    // TODO: Fetch from AgentConfig model
    // For now, return default prompts
    
    const defaultPrompts: Record<string, string> = {
      thought: `You are an expert reasoning assistant. Analyze the user's query and generate thoughtful considerations about the task.`,
      plan: `You are a planning expert. Create a detailed, step-by-step plan to accomplish the task.`,
      execution: `You are an execution expert. Execute the plan step by step, using available tools as needed.`,
      summary: `You are a summarization expert. Provide a clear, concise summary of the execution results.`,
    };
    
    return defaultPrompts[phase] || defaultPrompts.thought;
  } catch (error: any) {
    logger.error('[PromptEnhancer] Error getting base prompt:', error);
    throw error;
  }
}
```

### 2. Integration with Orchestrator Pipeline

Modify `src/utils/orchestratorPipeline.ts`:

```typescript
import { enhancePrompt, getBasePrompt } from '../services/promptEnhancer.js';

// In runOrchestratorPipeline, before each phase:

// Phase 1: Thought
const thoughtBasePrompt = await getBasePrompt(
  orchestratorConfig.agentConfigs.thought,
  'thought'
);

const enhancedThoughtPrompt = await enhancePrompt(
  thoughtBasePrompt,
  userQuery,
  execution.orchestratorId.toString(),
  'thought',
  {
    includeFewShot: true,
    includeContext: true,
    maxFewShotExamples: 3,
    useMetaPrompting: true,
  }
);

// Pass enhanced prompt to agent config
// TODO: Modify agent config call to accept enhanced system prompt

// Similar for plan, execution, summary phases
```

### 3. Agent Config Enhancement

Modify agent config handling to accept dynamic system prompts:

```typescript
// In the call to generate_thoughts, generate_plan, etc.:
// Add systemPrompt field to the request
const thoughtResult = await callMcpTool(
  config.agentMcpServerUrl,
  'generate_thoughts',
  {
    userQuery,
    agentConfigId: orchestratorConfig.agentConfigs.thought,
    conversationHistory,
    enableToolSearch: true,
    systemPrompt: enhancedThoughtPrompt, // Add enhanced prompt
  },
  { timeout: orchestratorConfig.timeouts.thought }
);
```

### 4. Prompt Enhancement Tools

Add to `src/tools/orchestratorTools.ts` or create new file:

```typescript
const enhancePromptSchema = z.object({
  basePrompt: z.string().describe('Base system prompt'),
  userQuery: z.string().describe('Current user query'),
  orchestratorId: z.string().describe('Orchestrator ID'),
  phase: z.enum(['thought', 'plan', 'execution', 'summary']).describe('Phase to enhance prompt for'),
  options: z.object({
    includeFewShot: z.boolean().optional(),
    includeContext: z.boolean().optional(),
    maxFewShotExamples: z.number().optional(),
    useMetaPrompting: z.boolean().optional(),
  }).optional(),
});

// Add tool:
enhance_prompt: {
  description: 'Enhance a system prompt with context and examples',
  inputSchema: zodToJsonSchema(enhancePromptSchema, { $refStrategy: 'none' }),
  handler: async (args: z.infer<typeof enhancePromptSchema>) => {
    try {
      const enhanced = await enhancePrompt(
        args.basePrompt,
        args.userQuery,
        args.orchestratorId,
        args.phase,
        args.options || {}
      );
      
      return createSuccessResponse({
        enhancedPrompt: enhanced,
        originalLength: args.basePrompt.length,
        enhancedLength: enhanced.length,
      });
    } catch (error: any) {
      return handleToolError(error, 'enhancing prompt');
    }
  },
},
```

## Configuration

Add to `.env`:
```
# Optional: Agent config for meta-prompting
META_PROMPTING_AGENT_CONFIG_ID=your-agent-config-id
```

## Testing

1. **Test prompt enhancement**:
   - Enhance prompt with few-shot examples
   - Verify examples are included
   - Verify context is added

2. **Test meta-prompting**:
   - Test LLM-based prompt generation
   - Verify generated prompt is coherent
   - Test fallback when meta-prompting fails

3. **Test integration**:
   - Test with orchestrator pipeline
   - Verify enhanced prompts are used
   - Test with different phases

4. **Test performance**:
   - Measure enhancement latency
   - Verify no blocking operations
   - Test with different query types

## Success Criteria

- ✅ Prompts are enhanced with relevant examples
- ✅ Context from similar executions is included
- ✅ Meta-prompting generates coherent prompts
- ✅ Enhanced prompts improve execution quality (measured by confidence/quality scores)
- ✅ Performance is acceptable (<1s for enhancement)
- ✅ Fallback works when enhancement fails

## Example Output

**Base Prompt:**
```
You are an expert reasoning assistant. Analyze the user's query and generate thoughtful considerations about the task.
```

**Enhanced Prompt:**
```
You are an expert reasoning assistant. Analyze the user's query and generate thoughtful considerations about the task.

## Examples of Successful Thoughts

### Example 1 (Similarity: 85.3%)

**User Query:** Analyze facility compliance status

**Thought:**
{
  "reasoning": "The user wants to analyze facility compliance...",
  "confidence": 85
}

**Confidence:** 85%

---

## Context from Similar Executions

**Similar Query 1:** Analyze facility compliance status
- Status: completed
- Similarity: 85.3%
- Summary: Successfully analyzed facility compliance...

[Generated optimized prompt via meta-prompting...]
```

## Next Steps

Once dynamic prompt enhancement is working, proceed to:
- **05-query-classification-system.md** - Classify queries for better routing
- **06-pattern-recognition-learning.md** - Integrate learned patterns

