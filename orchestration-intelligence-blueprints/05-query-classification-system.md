# Query Classification System

## Overview

Classify user queries into categories (analytical, creative, procedural, etc.) and route to optimized agent configs and prompts based on historical performance data.

## Goals

- Classify queries by type and complexity
- Identify optimal agent configs for each query category
- Route queries to best-performing configurations
- Learn optimal configs from execution history

## Dependencies

- 01-vector-embeddings-foundation.md
- 02-semantic-execution-search.md

## Implementation

### 1. Query Classification Service

Create `src/services/queryClassifier.ts`:

```typescript
import { findSimilarQueries } from '../services/searchService.js';
import { PerformanceMetrics } from '../models/index.js';
import { OrchestratorExecution } from '../models/index.js';
import { logger } from '../utils/logger.js';

export interface QueryClassification {
  category: 'analytical' | 'creative' | 'procedural' | 'debugging' | 'generation' | 'other';
  subcategory?: string;
  complexity: 'simple' | 'medium' | 'complex';
  confidence: number; // Classification confidence (0-100)
  suggestedConfig?: {
    agentConfigs?: {
      thought?: string;
      plan?: string;
      execute?: string;
      summary?: string;
    };
    temperature?: number;
    maxTokens?: number;
  };
  reasoning?: string;
}

/**
 * Classify a query based on similar past queries and patterns
 */
export async function classifyQuery(
  query: string,
  orchestratorId: string
): Promise<QueryClassification> {
  try {
    logger.info(`[QueryClassifier] Classifying query: ${query.substring(0, 50)}...`);
    
    // Step 1: Find similar queries
    const similarQueries = await findSimilarQueries(query, 10, orchestratorId);
    
    // Step 2: Analyze patterns in similar queries
    const patterns = analyzeQueryPatterns(similarQueries);
    
    // Step 3: Classify based on patterns and query content
    const classification = await classifyQueryWithLLM(query, patterns);
    
    // Step 4: Get optimal config for this category
    const optimalConfig = await getOptimalConfigForCategory(
      classification.category,
      orchestratorId
    );
    
    classification.suggestedConfig = optimalConfig;
    
    logger.info(`[QueryClassifier] Classified as: ${classification.category} (${classification.complexity}, confidence: ${classification.confidence}%)`);
    
    return classification;
  } catch (error: any) {
    logger.error('[QueryClassifier] Error classifying query:', error);
    // Return default classification
    return {
      category: 'other',
      complexity: 'medium',
      confidence: 0,
    };
  }
}

/**
 * Analyze patterns in similar queries
 */
function analyzeQueryPatterns(similarQueries: any[]): any {
  const patterns: any = {
    categories: {} as Record<string, number>,
    complexities: {} as Record<string, number>,
    successRates: {} as Record<string, number>,
    avgConfidence: {} as Record<string, number>,
  };
  
  for (const similar of similarQueries) {
    const execution = similar.execution;
    
    // Analyze query text for keywords
    const queryText = execution.userQuery.toLowerCase();
    
    // Category hints
    if (queryText.includes('analyze') || queryText.includes('analysis') || queryText.includes('report')) {
      patterns.categories.analytical = (patterns.categories.analytical || 0) + 1;
    }
    if (queryText.includes('create') || queryText.includes('generate') || queryText.includes('write')) {
      patterns.categories.generation = (patterns.categories.generation || 0) + 1;
    }
    if (queryText.includes('how') || queryText.includes('step') || queryText.includes('process')) {
      patterns.categories.procedural = (patterns.categories.procedural || 0) + 1;
    }
    if (queryText.includes('fix') || queryText.includes('debug') || queryText.includes('error')) {
      patterns.categories.debugging = (patterns.categories.debugging || 0) + 1;
    }
    
    // Complexity hints (word count, question marks, etc.)
    const wordCount = execution.userQuery.split(/\s+/).length;
    if (wordCount < 10) {
      patterns.complexities.simple = (patterns.complexities.simple || 0) + 1;
    } else if (wordCount < 30) {
      patterns.complexities.medium = (patterns.complexities.medium || 0) + 1;
    } else {
      patterns.complexities.complex = (patterns.complexities.complex || 0) + 1;
    }
    
    // Track success rates and confidence by category
    // TODO: Extract from PerformanceMetrics
  }
  
  return patterns;
}

/**
 * Use LLM to classify query (more accurate than pattern matching)
 */
async function classifyQueryWithLLM(
  query: string,
  patterns: any
): Promise<QueryClassification> {
  try {
    // Use execute_ai_call to classify query
    const classificationPrompt = `Classify the following user query into one of these categories:
- analytical: Analyzing data, generating reports, insights
- creative: Creative writing, brainstorming, ideation
- procedural: Step-by-step instructions, how-to questions
- debugging: Fixing errors, troubleshooting, debugging
- generation: Creating content, generating code/text
- other: Doesn't fit other categories

Also assess complexity:
- simple: Straightforward, single-step task
- medium: Multi-step task with clear requirements
- complex: Complex task requiring multiple steps and reasoning

**Query:** ${query}

**Patterns from similar queries:** ${JSON.stringify(patterns, null, 2)}

Return JSON:
{
  "category": "analytical|creative|procedural|debugging|generation|other",
  "subcategory": "optional subcategory",
  "complexity": "simple|medium|complex",
  "confidence": 0-100,
  "reasoning": "brief explanation"
}`;

    // TODO: Call execute_ai_call with classification prompt
    // For now, use simple pattern matching
    
    const category = getCategoryFromPatterns(patterns);
    const complexity = getComplexityFromPatterns(patterns);
    
    return {
      category,
      complexity,
      confidence: 70, // Default confidence
      reasoning: `Classified based on patterns from ${Object.keys(patterns.categories).length} similar queries`,
    };
  } catch (error: any) {
    logger.error('[QueryClassifier] Error in LLM classification:', error);
    throw error;
  }
}

function getCategoryFromPatterns(patterns: any): QueryClassification['category'] {
  const categories = patterns.categories || {};
  const maxCategory = Object.entries(categories).reduce((a, b) => 
    (b[1] as number) > (a[1] as number) ? b : a
  , ['other', 0]);
  
  return (maxCategory[0] as QueryClassification['category']) || 'other';
}

function getComplexityFromPatterns(patterns: any): QueryClassification['complexity'] {
  const complexities = patterns.complexities || {};
  const maxComplexity = Object.entries(complexities).reduce((a, b) => 
    (b[1] as number) > (a[1] as number) ? b : a
  , ['medium', 0]);
  
  return (maxComplexity[0] as QueryClassification['complexity']) || 'medium';
}

/**
 * Get optimal agent config for a query category based on historical performance
 */
async function getOptimalConfigForCategory(
  category: QueryClassification['category'],
  orchestratorId: string
): Promise<QueryClassification['suggestedConfig']> {
  try {
    // Find executions with this category
    // TODO: Store category in execution metadata
    
    // Get performance metrics for this category
    const metrics = await PerformanceMetrics.find({
      orchestratorId,
      // TODO: Filter by category when stored in metrics
    })
      .sort({ timestamp: -1 })
      .limit(100);
    
    if (metrics.length === 0) {
      return undefined; // No data to learn from
    }
    
    // Analyze which agent configs performed best for this category
    const configPerformance: Record<string, {
      successRate: number;
      avgConfidence: number;
      avgQuality: number;
      count: number;
    }> = {};
    
    for (const metric of metrics) {
      const configId = metric.agentConfigId || 'unknown';
      
      if (!configPerformance[configId]) {
        configPerformance[configId] = {
          successRate: 0,
          avgConfidence: 0,
          avgQuality: 0,
          count: 0,
        };
      }
      
      const perf = configPerformance[configId];
      perf.count++;
      
      if (metric.execution.status === 'success') {
        perf.successRate += 1;
      }
      
      if (metric.confidence.overall) {
        perf.avgConfidence += metric.confidence.overall;
      }
      
      if (metric.quality.outputCompleteness) {
        perf.avgQuality += metric.quality.outputCompleteness;
      }
    }
    
    // Calculate averages
    for (const configId in configPerformance) {
      const perf = configPerformance[configId];
      perf.successRate = (perf.successRate / perf.count) * 100;
      perf.avgConfidence = perf.avgConfidence / perf.count;
      perf.avgQuality = perf.avgQuality / perf.count;
    }
    
    // Find best performing config
    const bestConfig = Object.entries(configPerformance).reduce((best, [configId, perf]) => {
      const score = perf.successRate * 0.4 + perf.avgConfidence * 0.3 + perf.avgQuality * 0.3;
      const bestScore = best[1].successRate * 0.4 + best[1].avgConfidence * 0.3 + best[1].avgQuality * 0.3;
      return score > bestScore ? [configId, perf] : best;
    }, ['', { successRate: 0, avgConfidence: 0, avgQuality: 0, count: 0 }]);
    
    if (bestConfig[0]) {
      // TODO: Map config ID to agent configs for each phase
      return {
        // agentConfigs: { ... },
        temperature: category === 'creative' ? 0.8 : 0.7,
        maxTokens: 2000,
      };
    }
    
    return undefined;
  } catch (error: any) {
    logger.error('[QueryClassifier] Error getting optimal config:', error);
    return undefined;
  }
}
```

### 2. Classification Tools

Add to `src/tools/orchestratorTools.ts`:

```typescript
const classifyQuerySchema = z.object({
  query: z.string().describe('User query to classify'),
  orchestratorId: z.string().describe('Orchestrator ID'),
});

// Add tool:
classify_query: {
  description: 'Classify a user query and get optimal config recommendations',
  inputSchema: zodToJsonSchema(classifyQuerySchema, { $refStrategy: 'none' }),
  handler: async (args: z.infer<typeof classifyQuerySchema>) => {
    try {
      const classification = await classifyQuery(args.query, args.orchestratorId);
      
      return createSuccessResponse(classification);
    } catch (error: any) {
      return handleToolError(error, 'classifying query');
    }
  },
},
```

### 3. Integration with Pipeline

Modify `src/utils/orchestratorPipeline.ts`:

```typescript
import { classifyQuery } from '../services/queryClassifier.js';

// Before running pipeline:
const classification = await classifyQuery(userQuery, execution.orchestratorId.toString());

// Use suggested config if available
if (classification.suggestedConfig?.agentConfigs) {
  // Override orchestrator config with suggested config
  orchestratorConfig.agentConfigs = {
    ...orchestratorConfig.agentConfigs,
    ...classification.suggestedConfig.agentConfigs,
  };
}

// Log classification
logger.info(`[Orchestrator Pipeline] Query classified as: ${classification.category} (${classification.complexity})`);
```

### 4. Store Classification in Execution

Modify `OrchestratorExecution` model to store classification:

```typescript
// Add to OrchestratorExecution schema:
classification?: {
  category: string;
  complexity: string;
  confidence: number;
};
```

Store classification after classification:

```typescript
await execution.updateOne({
  'classification.category': classification.category,
  'classification.complexity': classification.complexity,
  'classification.confidence': classification.confidence,
});
```

## Testing

1. **Test classification**:
   - Classify different query types
   - Verify categories are correct
   - Verify complexity assessment

2. **Test optimal config**:
   - Verify config recommendations
   - Test with different categories
   - Verify config improves performance

3. **Test integration**:
   - Test with orchestrator pipeline
   - Verify classifications are stored
   - Test routing to optimal configs

## Success Criteria

- ✅ Queries are classified correctly (>85% accuracy)
- ✅ Optimal configs are recommended
- ✅ Classifications improve performance
- ✅ Classifications are stored for learning

## Example Output

```json
{
  "category": "analytical",
  "complexity": "medium",
  "confidence": 87,
  "reasoning": "Query contains 'analyze' and 'report', similar to analytical queries",
  "suggestedConfig": {
    "agentConfigs": {
      "thought": "config-123",
      "plan": "config-456",
      "execute": "config-789",
      "summary": "config-012"
    },
    "temperature": 0.7,
    "maxTokens": 2000
  }
}
```

## Next Steps

Once classification is working, proceed to:
- **06-pattern-recognition-learning.md** - Learn patterns from classified queries
- **07-execution-memory-bank.md** - Store classified execution memories

