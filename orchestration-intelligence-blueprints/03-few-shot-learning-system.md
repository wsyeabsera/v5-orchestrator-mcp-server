# Few-Shot Learning System

## Overview

Extract and format successful execution examples from search results to inject into prompts, enabling the orchestrator to learn from past successes.

## Goals

- Extract relevant examples from similar successful executions
- Format examples for prompt injection
- Select optimal examples based on similarity and quality
- Support different example types (thought, plan, execution, summary)

## Dependencies

- 01-vector-embeddings-foundation.md
- 02-semantic-execution-search.md

## Implementation

### 1. Few-Shot Example Service

Create `src/services/fewShotService.ts`:

```typescript
import { findSimilarSuccessfulExecutions, SimilarExecution } from '../services/searchService.js';
import { logger } from '../utils/logger.js';

export interface FewShotExample {
  executionId: string;
  query: string;
  thought?: any;
  plan?: any;
  execution?: any;
  summary?: string;
  confidence?: number;
  quality?: number;
  similarity: number;
}

export interface FewShotContext {
  examples: FewShotExample[];
  count: number;
  averageSimilarity: number;
  averageConfidence: number;
}

/**
 * Extract few-shot examples from similar successful executions
 */
export async function extractFewShotExamples(
  query: string,
  phase: 'thought' | 'plan' | 'execution' | 'summary',
  limit: number = 3,
  orchestratorId?: string
): Promise<FewShotContext> {
  try {
    logger.info(`[FewShotService] Extracting examples for phase: ${phase}, query: ${query.substring(0, 50)}...`);
    
    // Find similar successful executions
    const similarExecutions = await findSimilarSuccessfulExecutions(
      query,
      limit * 2, // Get more to filter
      orchestratorId
    );
    
    // Extract examples based on phase
    const examples: FewShotExample[] = [];
    
    for (const similar of similarExecutions) {
      const execution = similar.execution;
      
      // Skip if missing required phase data
      if (phase === 'thought' && !execution.results?.thought) continue;
      if (phase === 'plan' && !execution.results?.plan) continue;
      if (phase === 'execution' && !execution.results?.execution) continue;
      if (phase === 'summary' && !execution.results?.summary) continue;
      
      // Extract confidence and quality
      let confidence: number | undefined;
      let quality: number | undefined;
      
      // TODO: Fetch from PerformanceMetrics if available
      
      examples.push({
        executionId: similar.executionId,
        query: execution.userQuery,
        thought: execution.results?.thought,
        plan: execution.results?.plan,
        execution: execution.results?.execution,
        summary: execution.results?.summary,
        confidence,
        quality,
        similarity: similar.similarity,
      });
      
      // Stop when we have enough examples
      if (examples.length >= limit) {
        break;
      }
    }
    
    // Calculate averages
    const averageSimilarity = examples.length > 0
      ? examples.reduce((sum, e) => sum + e.similarity, 0) / examples.length
      : 0;
    
    const averageConfidence = examples.length > 0
      ? examples.filter(e => e.confidence).reduce((sum, e) => sum + (e.confidence || 0), 0) / examples.filter(e => e.confidence).length
      : 0;
    
    logger.info(`[FewShotService] Extracted ${examples.length} examples with avg similarity: ${averageSimilarity.toFixed(2)}`);
    
    return {
      examples,
      count: examples.length,
      averageSimilarity,
      averageConfidence,
    };
  } catch (error: any) {
    logger.error('[FewShotService] Error extracting few-shot examples:', error);
    throw error;
  }
}

/**
 * Format examples for prompt injection
 */
export function formatFewShotExamples(
  examples: FewShotExample[],
  phase: 'thought' | 'plan' | 'execution' | 'summary'
): string {
  if (examples.length === 0) {
    return '';
  }
  
  let formatted = `\n\n## Examples of Successful ${phase.charAt(0).toUpperCase() + phase.slice(1)}s\n\n`;
  
  examples.forEach((example, index) => {
    formatted += `### Example ${index + 1} (Similarity: ${(example.similarity * 100).toFixed(1)}%)\n\n`;
    formatted += `**User Query:** ${example.query}\n\n`;
    
    if (phase === 'thought' && example.thought) {
      const thoughtText = typeof example.thought === 'string'
        ? example.thought
        : JSON.stringify(example.thought, null, 2);
      formatted += `**Thought:**\n${thoughtText}\n\n`;
    }
    
    if (phase === 'plan' && example.plan) {
      const planText = typeof example.plan === 'string'
        ? example.plan
        : JSON.stringify(example.plan, null, 2);
      formatted += `**Plan:**\n${planText}\n\n`;
    }
    
    if (phase === 'execution' && example.execution) {
      const execText = typeof example.execution === 'string'
        ? example.execution
        : JSON.stringify(example.execution, null, 2);
      formatted += `**Execution:**\n${execText}\n\n`;
    }
    
    if (phase === 'summary' && example.summary) {
      formatted += `**Summary:**\n${example.summary}\n\n`;
    }
    
    if (example.confidence) {
      formatted += `**Confidence:** ${example.confidence}%\n\n`;
    }
    
    formatted += `---\n\n`;
  });
  
  return formatted;
}

/**
 * Format examples in JSON format (for structured prompts)
 */
export function formatFewShotExamplesJSON(
  examples: FewShotExample[],
  phase: 'thought' | 'plan' | 'execution' | 'summary'
): string {
  if (examples.length === 0) {
    return '';
  }
  
  const formattedExamples = examples.map((example, index) => {
    const formatted: any = {
      example: index + 1,
      query: example.query,
      similarity: example.similarity,
    };
    
    if (phase === 'thought' && example.thought) {
      formatted.thought = example.thought;
    }
    if (phase === 'plan' && example.plan) {
      formatted.plan = example.plan;
    }
    if (phase === 'execution' && example.execution) {
      formatted.execution = example.execution;
    }
    if (phase === 'summary' && example.summary) {
      formatted.summary = example.summary;
    }
    if (example.confidence) {
      formatted.confidence = example.confidence;
    }
    
    return formatted;
  });
  
  return JSON.stringify(formattedExamples, null, 2);
}

/**
 * Get few-shot examples with smart selection
 */
export async function getSmartFewShotExamples(
  query: string,
  phase: 'thought' | 'plan' | 'execution' | 'summary',
  orchestratorId?: string,
  options?: {
    minSimilarity?: number; // Minimum similarity threshold (default: 0.7)
    maxExamples?: number; // Maximum examples (default: 3)
    requireHighQuality?: boolean; // Only include high-quality examples (default: false)
  }
): Promise<FewShotContext> {
  const minSimilarity = options?.minSimilarity || 0.7;
  const maxExamples = options?.maxExamples || 3;
  const requireHighQuality = options?.requireHighQuality || false;
  
  // Get examples
  const context = await extractFewShotExamples(
    query,
    phase,
    maxExamples * 2, // Get more to filter
    orchestratorId
  );
  
  // Filter by similarity
  const filtered = context.examples.filter(e => e.similarity >= minSimilarity);
  
  // Filter by quality if required
  const qualityFiltered = requireHighQuality
    ? filtered.filter(e => e.quality && e.quality >= 80)
    : filtered;
  
  // Sort by similarity (descending) and take top N
  const sorted = qualityFiltered.sort((a, b) => b.similarity - a.similarity);
  const selected = sorted.slice(0, maxExamples);
  
  return {
    examples: selected,
    count: selected.length,
    averageSimilarity: selected.length > 0
      ? selected.reduce((sum, e) => sum + e.similarity, 0) / selected.length
      : 0,
    averageConfidence: selected.length > 0
      ? selected.filter(e => e.confidence).reduce((sum, e) => sum + (e.confidence || 0), 0) / selected.filter(e => e.confidence).length
      : 0,
  };
}
```

### 2. Integration with Prompt Enhancement

Update `src/services/promptEnhancer.ts` (see 04-dynamic-prompt-enhancement.md):

```typescript
import { getSmartFewShotExamples, formatFewShotExamples } from './fewShotService.js';

// In enhancePrompt function:
const fewShotContext = await getSmartFewShotExamples(
  userQuery,
  phase,
  orchestratorId,
  {
    minSimilarity: 0.7,
    maxExamples: 3,
    requireHighQuality: true,
  }
);

if (fewShotContext.examples.length > 0) {
  const examplesText = formatFewShotExamples(fewShotContext.examples, phase);
  enhancedPrompt += examplesText;
}
```

### 3. Few-Shot Tools

Add to `src/tools/searchTools.ts`:

```typescript
const extractFewShotExamplesSchema = z.object({
  query: z.string().describe('User query to find similar examples for'),
  phase: z.enum(['thought', 'plan', 'execution', 'summary']).describe('Which phase to extract examples for'),
  limit: z.number().optional().default(3).describe('Maximum number of examples'),
  orchestratorId: z.string().optional().describe('Filter by orchestrator ID'),
  minSimilarity: z.number().min(0).max(1).optional().default(0.7).describe('Minimum similarity threshold'),
  requireHighQuality: z.boolean().optional().default(false).describe('Only include high-quality examples'),
});

// Add to searchTools:
extract_few_shot_examples: {
  description: 'Extract few-shot learning examples from similar successful executions',
  inputSchema: zodToJsonSchema(extractFewShotExamplesSchema, { $refStrategy: 'none' }),
  handler: async (args: z.infer<typeof extractFewShotExamplesSchema>) => {
    try {
      const validatedArgs = extractFewShotExamplesSchema.parse(args);
      
      const context = await getSmartFewShotExamples(
        validatedArgs.query,
        validatedArgs.phase,
        validatedArgs.orchestratorId,
        {
          minSimilarity: validatedArgs.minSimilarity,
          maxExamples: validatedArgs.limit,
          requireHighQuality: validatedArgs.requireHighQuality,
        }
      );
      
      return createSuccessResponse({
        examples: context.examples.map(e => ({
          executionId: e.executionId,
          query: e.query,
          similarity: e.similarity,
          confidence: e.confidence,
          quality: e.quality,
          // Include phase-specific data
          ...(validatedArgs.phase === 'thought' && { thought: e.thought }),
          ...(validatedArgs.phase === 'plan' && { plan: e.plan }),
          ...(validatedArgs.phase === 'execution' && { execution: e.execution }),
          ...(validatedArgs.phase === 'summary' && { summary: e.summary }),
        })),
        count: context.count,
        averageSimilarity: context.averageSimilarity,
        averageConfidence: context.averageConfidence,
      });
    } catch (error: any) {
      return handleToolError(error, 'extracting few-shot examples');
    }
  },
},
```

## Testing

1. **Test example extraction**:
   - Extract examples for each phase
   - Verify examples are relevant
   - Verify similarity thresholds work

2. **Test formatting**:
   - Format examples as markdown
   - Format examples as JSON
   - Verify formatting is correct

3. **Test smart selection**:
   - Test minSimilarity filter
   - Test requireHighQuality filter
   - Test maxExamples limit
   - Verify best examples are selected

4. **Test integration**:
   - Test with prompt enhancement
   - Verify examples are injected correctly
   - Test with different phases

## Success Criteria

- ✅ Can extract relevant examples from similar executions
- ✅ Examples are formatted correctly for prompt injection
- ✅ Smart selection filters work correctly
- ✅ Examples improve prompt quality (measured by confidence scores)
- ✅ Performance is acceptable (<200ms for extraction)

## Example Output

**Formatted Markdown:**
```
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

### Example 2 (Similarity: 78.1%)

**User Query:** Check facility inspection results

**Thought:**
{
  "reasoning": "Similar to previous query, need to gather inspection data...",
  "confidence": 82
}

**Confidence:** 82%

---
```

## Next Steps

Once few-shot learning is working, proceed to:
- **04-dynamic-prompt-enhancement.md** - Integrate examples into prompt generation
- **05-query-classification-system.md** - Use examples for classification

