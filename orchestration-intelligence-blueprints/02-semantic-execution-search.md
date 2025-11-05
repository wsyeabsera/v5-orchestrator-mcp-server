# Semantic Execution Search

## Overview

Build semantic search capabilities to find similar past executions based on query similarity, enabling the orchestrator to learn from history.

## Goals

- Search for similar executions using vector similarity
- Filter by orchestrator, status, confidence, quality
- Support multiple search types (query, thought, plan, summary, combined)
- Return relevant execution context for analysis

## Dependencies

- 01-vector-embeddings-foundation.md (must be completed first)

## Implementation

### 1. Search Service

Create `src/services/searchService.ts`:

```typescript
import { generateEmbedding } from '../utils/embeddings.js';
import { searchSimilarExecutions } from '../utils/pinecone.js';
import { OrchestratorExecution } from '../models/index.js';
import { logger } from '../utils/logger.js';

export interface SearchFilters {
  orchestratorId?: string;
  status?: 'completed' | 'failed' | 'paused';
  minConfidence?: number;
  minQuality?: number;
  type?: 'query' | 'thought' | 'plan' | 'summary' | 'combined';
}

export interface SimilarExecution {
  executionId: string;
  similarity: number;
  execution: any; // Full execution document
  matchedPart: 'query' | 'thought' | 'plan' | 'summary' | 'combined';
}

/**
 * Find similar executions using semantic search
 */
export async function findSimilarExecutions(
  query: string,
  limit: number = 10,
  filters?: SearchFilters
): Promise<SimilarExecution[]> {
  try {
    logger.info(`[SearchService] Searching for similar executions: ${query.substring(0, 50)}...`);
    
    // Generate embedding for search query
    const queryEmbedding = await generateEmbedding(query);
    
    // Search Pinecone
    const pineconeResults = await searchSimilarExecutions(
      queryEmbedding,
      limit * 2, // Get more results to filter
      filters
    );
    
    // Fetch full execution documents
    const executionIds = [...new Set(pineconeResults.map(r => r.executionId))];
    const executions = await OrchestratorExecution.find({
      _id: { $in: executionIds },
    });
    
    // Create map for quick lookup
    const executionMap = new Map(
      executions.map(e => [e._id.toString(), e])
    );
    
    // Combine Pinecone results with execution data
    const results: SimilarExecution[] = [];
    for (const pineconeResult of pineconeResults) {
      const execution = executionMap.get(pineconeResult.executionId);
      if (execution) {
        results.push({
          executionId: pineconeResult.executionId,
          similarity: pineconeResult.score,
          execution: execution.toObject(),
          matchedPart: pineconeResult.metadata?.type || 'combined',
        });
      }
      
      // Stop when we have enough results
      if (results.length >= limit) {
        break;
      }
    }
    
    logger.info(`[SearchService] Found ${results.length} similar executions`);
    return results;
  } catch (error: any) {
    logger.error('[SearchService] Error finding similar executions:', error);
    throw error;
  }
}

/**
 * Find similar successful executions (for few-shot learning)
 */
export async function findSimilarSuccessfulExecutions(
  query: string,
  limit: number = 5,
  orchestratorId?: string
): Promise<SimilarExecution[]> {
  return findSimilarExecutions(query, limit, {
    status: 'completed',
    minConfidence: 70,
    minQuality: 70,
    orchestratorId,
    type: 'combined', // Use combined for best matches
  });
}

/**
 * Find similar failed executions (for failure analysis)
 */
export async function findSimilarFailedExecutions(
  query: string,
  limit: number = 5,
  orchestratorId?: string
): Promise<SimilarExecution[]> {
  return findSimilarExecutions(query, limit, {
    status: 'failed',
    orchestratorId,
    type: 'combined',
  });
}

/**
 * Find similar queries (for query classification)
 */
export async function findSimilarQueries(
  query: string,
  limit: number = 10,
  orchestratorId?: string
): Promise<SimilarExecution[]> {
  return findSimilarExecutions(query, limit, {
    orchestratorId,
    type: 'query', // Search by query only
  });
}
```

### 2. Search Tools

Create `src/tools/searchTools.ts`:

```typescript
import { z } from 'zod';
import { zodToJsonSchema } from 'zod-to-json-schema';
import {
  createSuccessResponse,
  createErrorResponse,
  handleToolError,
} from '../utils/toolHelpers.js';
import { logger } from '../utils/logger.js';
import {
  findSimilarExecutions,
  findSimilarSuccessfulExecutions,
  findSimilarFailedExecutions,
  findSimilarQueries,
} from '../services/searchService.js';

const searchExecutionsSchema = z.object({
  query: z.string().describe('Search query text'),
  limit: z.number().optional().default(10).describe('Maximum number of results'),
  orchestratorId: z.string().optional().describe('Filter by orchestrator ID'),
  status: z.enum(['completed', 'failed', 'paused']).optional().describe('Filter by status'),
  minConfidence: z.number().min(0).max(100).optional().describe('Minimum confidence score'),
  minQuality: z.number().min(0).max(100).optional().describe('Minimum quality score'),
  searchType: z.enum(['query', 'thought', 'plan', 'summary', 'combined']).optional().default('combined').describe('What to search'),
});

const findSuccessfulSchema = z.object({
  query: z.string().describe('Search query text'),
  limit: z.number().optional().default(5).describe('Maximum number of results'),
  orchestratorId: z.string().optional().describe('Filter by orchestrator ID'),
});

const findFailedSchema = z.object({
  query: z.string().describe('Search query text'),
  limit: z.number().optional().default(5).describe('Maximum number of results'),
  orchestratorId: z.string().optional().describe('Filter by orchestrator ID'),
});

export const searchTools = {
  search_similar_executions: {
    description: 'Search for similar past executions using semantic search',
    inputSchema: zodToJsonSchema(searchExecutionsSchema, { $refStrategy: 'none' }),
    handler: async (args: z.infer<typeof searchExecutionsSchema>) => {
      try {
        const validatedArgs = searchExecutionsSchema.parse(args);
        
        const filters: any = {};
        if (validatedArgs.orchestratorId) {
          filters.orchestratorId = validatedArgs.orchestratorId;
        }
        if (validatedArgs.status) {
          filters.status = validatedArgs.status;
        }
        if (validatedArgs.minConfidence) {
          filters.minConfidence = validatedArgs.minConfidence;
        }
        if (validatedArgs.minQuality) {
          filters.minQuality = validatedArgs.minQuality;
        }
        if (validatedArgs.searchType) {
          filters.type = validatedArgs.searchType;
        }
        
        const results = await findSimilarExecutions(
          validatedArgs.query,
          validatedArgs.limit,
          filters
        );
        
        return createSuccessResponse({
          total: results.length,
          results: results.map(r => ({
            executionId: r.executionId,
            similarity: r.similarity,
            matchedPart: r.matchedPart,
            userQuery: r.execution.userQuery,
            status: r.execution.status,
            confidence: r.execution.results?.confidence,
            quality: r.execution.results?.quality,
            summary: r.execution.results?.summary,
            startedAt: r.execution.startedAt,
            completedAt: r.execution.completedAt,
          })),
        });
      } catch (error: any) {
        return handleToolError(error, 'searching similar executions');
      }
    },
  },

  find_similar_successful_executions: {
    description: 'Find similar successful executions (for few-shot learning)',
    inputSchema: zodToJsonSchema(findSuccessfulSchema, { $refStrategy: 'none' }),
    handler: async (args: z.infer<typeof findSuccessfulSchema>) => {
      try {
        const validatedArgs = findSuccessfulSchema.parse(args);
        
        const results = await findSimilarSuccessfulExecutions(
          validatedArgs.query,
          validatedArgs.limit,
          validatedArgs.orchestratorId
        );
        
        return createSuccessResponse({
          total: results.length,
          results: results.map(r => ({
            executionId: r.executionId,
            similarity: r.similarity,
            userQuery: r.execution.userQuery,
            summary: r.execution.results?.summary,
            thought: r.execution.results?.thought,
            plan: r.execution.results?.plan,
            startedAt: r.execution.startedAt,
          })),
        });
      } catch (error: any) {
        return handleToolError(error, 'finding similar successful executions');
      }
    },
  },

  find_similar_failed_executions: {
    description: 'Find similar failed executions (for failure analysis)',
    inputSchema: zodToJsonSchema(findFailedSchema, { $refStrategy: 'none' }),
    handler: async (args: z.infer<typeof findFailedSchema>) => {
      try {
        const validatedArgs = findFailedSchema.parse(args);
        
        const results = await findSimilarFailedExecutions(
          validatedArgs.query,
          validatedArgs.limit,
          validatedArgs.orchestratorId
        );
        
        return createSuccessResponse({
          total: results.length,
          results: results.map(r => ({
            executionId: r.executionId,
            similarity: r.similarity,
            userQuery: r.execution.userQuery,
            error: r.execution.results?.error,
            executionMessage: r.execution.executionMessage,
            startedAt: r.execution.startedAt,
          })),
        });
      } catch (error: any) {
        return handleToolError(error, 'finding similar failed executions');
      }
    },
  },
};
```

### 3. Export Tools

Add to `src/tools/index.ts`:

```typescript
export { searchTools } from './searchTools.js';

// In tools object:
...searchTools,
```

### 4. Usage Examples

**Example 1: Find similar successful executions**
```typescript
const results = await findSimilarSuccessfulExecutions(
  "Analyze facility compliance",
  5,
  orchestratorId
);
```

**Example 2: Search with filters**
```typescript
const results = await findSimilarExecutions(
  "Create a new inspection",
  10,
  {
    status: 'completed',
    minConfidence: 80,
    orchestratorId: 'abc123',
    type: 'combined',
  }
);
```

**Example 3: Find similar failed executions**
```typescript
const failures = await findSimilarFailedExecutions(
  "Update shipment status",
  5
);
```

## Testing

1. **Test basic search**:
   - Search for similar executions
   - Verify results are returned
   - Verify similarity scores are reasonable (0-1)

2. **Test filters**:
   - Filter by orchestrator
   - Filter by status
   - Filter by confidence/quality
   - Verify filters work correctly

3. **Test search types**:
   - Search by query
   - Search by combined
   - Verify different types return different results

4. **Test performance**:
   - Measure search latency
   - Verify no blocking operations
   - Test with large datasets

## Success Criteria

- ✅ Can search for similar executions
- ✅ Filters work correctly
- ✅ Search returns relevant results (>80% similarity for exact matches)
- ✅ Performance is acceptable (<500ms for search)
- ✅ Handles edge cases (no results, empty query, etc.)

## Next Steps

Once semantic search is working, proceed to:
- **03-few-shot-learning-system.md** - Extract examples from search results
- **05-query-classification-system.md** - Use search for query classification

