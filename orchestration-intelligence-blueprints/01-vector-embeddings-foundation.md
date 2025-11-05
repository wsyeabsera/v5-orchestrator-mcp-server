# Vector Embeddings Foundation

## Overview

Implement vector embeddings for orchestrator executions to enable semantic search and similarity matching. This is the foundation for all intelligence features.

## Goals

- Generate embeddings for execution queries, results, and summaries
- Store embeddings in Pinecone for fast similarity search
- Support 768-dimensional embeddings (nomic-embed-text)
- Enable semantic search over execution history

## Implementation

### 1. Configuration

Add to `src/config.ts`:

```typescript
export const config = {
  // ... existing config
  pineconeApiKey: process.env.PINECONE_API_KEY || '',
  pineconeExecutionsIndexName: process.env.PINECONE_EXECUTIONS_INDEX_NAME || 'orchestrator-executions-index',
  ollamaUrl: process.env.OLLAMA_URL || 'http://localhost:11434',
};
```

Add to `.env`:
```
PINECONE_API_KEY=your-pinecone-api-key
PINECONE_EXECUTIONS_INDEX_NAME=orchestrator-executions-index
OLLAMA_URL=http://localhost:11434
```

### 2. Embeddings Service

Create `src/utils/embeddings.ts`:

```typescript
import { Ollama } from 'ollama';
import { config } from '../config.js';
import { logger } from './logger.js';

// Initialize Ollama client
const ollama = new Ollama({
  host: config.ollamaUrl,
});

/**
 * Generate embedding using Ollama nomic-embed-text:latest
 */
export async function generateEmbedding(text: string): Promise<number[]> {
  if (!text || text.trim().length === 0) {
    throw new Error('Text cannot be empty');
  }

  try {
    const response = await ollama.embeddings({
      model: 'nomic-embed-text:latest',
      prompt: text,
    });

    if (!response || !response.embedding) {
      throw new Error('Invalid response from Ollama: missing embedding');
    }

    const embedding = response.embedding;
    
    if (!Array.isArray(embedding) || embedding.length === 0) {
      throw new Error('Invalid embedding format from Ollama');
    }

    logger.debug(`[Embeddings] Generated embedding of dimension ${embedding.length} for text: ${text.substring(0, 50)}...`);
    return embedding;
  } catch (error: any) {
    logger.error('[Embeddings] Error generating embedding:', error);
    if (error.message?.includes('ECONNREFUSED') || error.message?.includes('connect')) {
      throw new Error(`Cannot connect to Ollama at ${config.ollamaUrl}. Make sure Ollama is running locally.`);
    }
    throw new Error(`Failed to generate embedding: ${error.message || error}`);
  }
}

/**
 * Get the embedding dimension for nomic-embed-text:latest
 * nomic-embed-text uses 768 dimensions
 */
export function getEmbeddingDimension(): number {
  return 768;
}
```

### 3. Pinecone Service

Create `src/utils/pinecone.ts`:

```typescript
import { Pinecone } from '@pinecone-database/pinecone';
import { config } from '../config.js';
import { logger } from './logger.js';
import { getEmbeddingDimension } from './embeddings.js';

let pineconeClient: Pinecone | null = null;
let pineconeExecutionsIndex: any = null;

/**
 * Initialize Pinecone client
 */
export async function initializePinecone(): Promise<void> {
  if (!config.pineconeApiKey) {
    throw new Error('PINECONE_API_KEY is not configured');
  }

  try {
    pineconeClient = new Pinecone({
      apiKey: config.pineconeApiKey,
    });
    logger.info('[Pinecone] Client initialized successfully');
  } catch (error: any) {
    logger.error('[Pinecone] Error initializing client:', error);
    throw new Error(`Failed to initialize Pinecone: ${error.message}`);
  }
}

/**
 * Get or create Pinecone index for executions
 */
export async function getExecutionsIndex() {
  if (!pineconeClient) {
    await initializePinecone();
  }

  if (!config.pineconeExecutionsIndexName) {
    throw new Error('PINECONE_EXECUTIONS_INDEX_NAME is not configured');
  }

  if (pineconeExecutionsIndex) {
    return pineconeExecutionsIndex;
  }

  try {
    const indexList = await pineconeClient!.listIndexes();
    const indexExists = indexList.indexes?.some(
      (idx: any) => idx.name === config.pineconeExecutionsIndexName
    );

    if (!indexExists) {
      // Create index if it doesn't exist
      const dimension = getEmbeddingDimension();
      logger.info(`[Pinecone] Creating executions index ${config.pineconeExecutionsIndexName} with dimension ${dimension}`);
      await pineconeClient!.createIndex({
        name: config.pineconeExecutionsIndexName,
        dimension: dimension,
        metric: 'cosine',
        spec: {
          serverless: {
            cloud: 'aws',
            region: 'us-east-1',
          },
        },
      });
      
      // Wait for index to be ready
      await new Promise(resolve => setTimeout(resolve, 2000));
    }

    pineconeExecutionsIndex = pineconeClient!.index(config.pineconeExecutionsIndexName);
    logger.info(`[Pinecone] Connected to executions index: ${config.pineconeExecutionsIndexName}`);
    return pineconeExecutionsIndex;
  } catch (error: any) {
    logger.error('[Pinecone] Error getting executions index:', error);
    throw new Error(`Failed to get Pinecone executions index: ${error.message}`);
  }
}

/**
 * Upsert execution embedding into Pinecone
 */
export async function upsertExecutionEmbedding(
  executionId: string,
  embeddings: {
    query?: number[];
    thought?: number[];
    plan?: number[];
    summary?: number[];
    combined?: number[];
  },
  metadata: {
    orchestratorId: string;
    userQuery: string;
    status: 'completed' | 'failed' | 'paused';
    confidence?: number;
    quality?: number;
    startedAt: Date;
    completedAt?: Date;
  }
): Promise<void> {
  try {
    const index = await getExecutionsIndex();
    
    // Store separate embeddings for different parts
    const vectors: any[] = [];
    
    if (embeddings.query) {
      vectors.push({
        id: `${executionId}-query`,
        values: embeddings.query,
        metadata: {
          executionId,
          type: 'query',
          ...metadata,
        },
      });
    }
    
    if (embeddings.thought) {
      vectors.push({
        id: `${executionId}-thought`,
        values: embeddings.thought,
        metadata: {
          executionId,
          type: 'thought',
          ...metadata,
        },
      });
    }
    
    if (embeddings.plan) {
      vectors.push({
        id: `${executionId}-plan`,
        values: embeddings.plan,
        metadata: {
          executionId,
          type: 'plan',
          ...metadata,
        },
      });
    }
    
    if (embeddings.summary) {
      vectors.push({
        id: `${executionId}-summary`,
        values: embeddings.summary,
        metadata: {
          executionId,
          type: 'summary',
          ...metadata,
        },
      });
    }
    
    // Combined embedding for overall search
    if (embeddings.combined) {
      vectors.push({
        id: `${executionId}-combined`,
        values: embeddings.combined,
        metadata: {
          executionId,
          type: 'combined',
          ...metadata,
        },
      });
    }
    
    if (vectors.length > 0) {
      await index.upsert(vectors);
      logger.debug(`[Pinecone] Upserted ${vectors.length} embeddings for execution: ${executionId}`);
    }
  } catch (error: any) {
    logger.error(`[Pinecone] Error upserting execution embedding for ${executionId}:`, error);
    throw error;
  }
}

/**
 * Search for similar executions in Pinecone
 */
export async function searchSimilarExecutions(
  queryEmbedding: number[],
  topK: number = 10,
  filters?: {
    orchestratorId?: string;
    status?: 'completed' | 'failed' | 'paused';
    minConfidence?: number;
    minQuality?: number;
    type?: 'query' | 'thought' | 'plan' | 'summary' | 'combined';
  }
): Promise<Array<{
  executionId: string;
  score: number;
  metadata: any;
}>> {
  try {
    const index = await getExecutionsIndex();
    
    const filter: any = {};
    if (filters?.orchestratorId) {
      filter.orchestratorId = filters.orchestratorId;
    }
    if (filters?.status) {
      filter.status = filters.status;
    }
    if (filters?.minConfidence) {
      filter.confidence = { $gte: filters.minConfidence };
    }
    if (filters?.minQuality) {
      filter.quality = { $gte: filters.minQuality };
    }
    if (filters?.type) {
      filter.type = filters.type;
    }
    
    const queryRequest: any = {
      vector: queryEmbedding,
      topK,
      includeMetadata: true,
    };
    
    if (Object.keys(filter).length > 0) {
      queryRequest.filter = filter;
    }
    
    const queryResponse = await index.query(queryRequest);
    
    const results = (queryResponse.matches || []).map((match: any) => ({
      executionId: match.metadata?.executionId || match.id.split('-')[0],
      score: match.score || 0,
      metadata: match.metadata || {},
    }));
    
    logger.debug(`[Pinecone] Found ${results.length} similar executions`);
    return results;
  } catch (error: any) {
    logger.error('[Pinecone] Error searching similar executions:', error);
    throw error;
  }
}

/**
 * Delete execution embeddings from Pinecone
 */
export async function deleteExecutionEmbedding(executionId: string): Promise<void> {
  try {
    const index = await getExecutionsIndex();
    
    // Delete all embeddings for this execution
    const ids = [
      `${executionId}-query`,
      `${executionId}-thought`,
      `${executionId}-plan`,
      `${executionId}-summary`,
      `${executionId}-combined`,
    ];
    
    await index.deleteMany(ids);
    logger.debug(`[Pinecone] Deleted embeddings for execution: ${executionId}`);
  } catch (error: any) {
    logger.error(`[Pinecone] Error deleting execution embedding for ${executionId}:`, error);
    throw error;
  }
}
```

### 4. Embedding Generation Service

Create `src/services/embeddingService.ts`:

```typescript
import { generateEmbedding } from '../utils/embeddings.js';
import { upsertExecutionEmbedding } from '../utils/pinecone.js';
import { OrchestratorExecution } from '../models/index.js';
import { logger } from '../utils/logger.js';

/**
 * Generate and store embeddings for an execution
 */
export async function generateExecutionEmbeddings(executionId: string): Promise<void> {
  try {
    const execution = await OrchestratorExecution.findById(executionId);
    if (!execution) {
      throw new Error(`Execution not found: ${executionId}`);
    }
    
    logger.info(`[EmbeddingService] Generating embeddings for execution: ${executionId}`);
    
    const embeddings: any = {};
    
    // Generate query embedding
    if (execution.userQuery) {
      embeddings.query = await generateEmbedding(execution.userQuery);
    }
    
    // Generate thought embedding
    if (execution.results?.thought) {
      const thoughtText = typeof execution.results.thought === 'string'
        ? execution.results.thought
        : JSON.stringify(execution.results.thought);
      embeddings.thought = await generateEmbedding(thoughtText);
    }
    
    // Generate plan embedding
    if (execution.results?.plan) {
      const planText = typeof execution.results.plan === 'string'
        ? execution.results.plan
        : JSON.stringify(execution.results.plan);
      embeddings.plan = await generateEmbedding(planText);
    }
    
    // Generate summary embedding
    if (execution.results?.summary) {
      embeddings.summary = await generateEmbedding(execution.results.summary);
    }
    
    // Generate combined embedding (query + summary)
    if (execution.userQuery && execution.results?.summary) {
      const combinedText = `${execution.userQuery}\n\n${execution.results.summary}`;
      embeddings.combined = await generateEmbedding(combinedText);
    }
    
    // Get confidence and quality from PerformanceMetrics if available
    let confidence: number | undefined;
    let quality: number | undefined;
    
    // TODO: Fetch from PerformanceMetrics model
    
    // Store embeddings in Pinecone
    await upsertExecutionEmbedding(
      executionId,
      embeddings,
      {
        orchestratorId: execution.orchestratorId.toString(),
        userQuery: execution.userQuery,
        status: execution.status === 'completed' ? 'completed' : 
                execution.status === 'failed' ? 'failed' : 'paused',
        confidence,
        quality,
        startedAt: execution.startedAt,
        completedAt: execution.completedAt,
      }
    );
    
    logger.info(`[EmbeddingService] Successfully generated and stored embeddings for execution: ${executionId}`);
  } catch (error: any) {
    logger.error(`[EmbeddingService] Error generating embeddings for execution ${executionId}:`, error);
    throw error;
  }
}
```

### 5. Integration into Pipeline

Modify `src/utils/orchestratorPipeline.ts` to generate embeddings after execution completes:

```typescript
// At the end of runOrchestratorPipeline, after execution completes:
import { generateExecutionEmbeddings } from '../services/embeddingService.js';

// ... existing code ...

// After execution completes successfully
if (executionCode === ExecutionCode.ORCHESTRATION_SUCCESS) {
  // Generate embeddings asynchronously (don't block)
  generateExecutionEmbeddings(executionId).catch((error) => {
    logger.error(`[Orchestrator Pipeline] Failed to generate embeddings:`, error);
    // Don't throw - embedding generation is non-critical
  });
}
```

### 6. Backfill Existing Executions

Create `src/scripts/backfillEmbeddings.ts`:

```typescript
import mongoose from 'mongoose';
import { config } from '../config.js';
import { connectDB } from '../db.js';
import { OrchestratorExecution } from '../models/index.js';
import { generateExecutionEmbeddings } from '../services/embeddingService.js';

async function backfillEmbeddings() {
  try {
    await connectDB();
    
    const executions = await OrchestratorExecution.find({
      status: { $in: ['completed', 'failed'] },
    });
    
    console.log(`Found ${executions.length} executions to backfill`);
    
    for (const execution of executions) {
      try {
        console.log(`Processing execution ${execution._id}...`);
        await generateExecutionEmbeddings(execution._id.toString());
        console.log(`✓ Completed execution ${execution._id}`);
      } catch (error: any) {
        console.error(`✗ Failed execution ${execution._id}:`, error.message);
      }
    }
    
    console.log('Backfill complete!');
    process.exit(0);
  } catch (error: any) {
    console.error('Backfill failed:', error);
    process.exit(1);
  }
}

backfillEmbeddings();
```

## Dependencies

Add to `package.json`:

```json
{
  "dependencies": {
    "@pinecone-database/pinecone": "^6.1.3",
    "ollama": "^0.6.2"
  }
}
```

## Testing

1. **Test embedding generation**:
   - Verify Ollama connection
   - Generate embeddings for sample text
   - Verify 768-dimensional output

2. **Test Pinecone integration**:
   - Verify Pinecone connection
   - Create index if needed
   - Upsert test embeddings
   - Query test embeddings

3. **Test execution embedding**:
   - Run a test execution
   - Verify embeddings are generated
   - Verify embeddings are stored in Pinecone

4. **Test backfill**:
   - Run backfill script
   - Verify existing executions get embeddings
   - Verify no errors occur

## Success Criteria

- ✅ Embeddings generated for all execution parts (query, thought, plan, summary)
- ✅ Embeddings stored in Pinecone with proper metadata
- ✅ Can query Pinecone for similar executions
- ✅ Backfill script processes all existing executions
- ✅ No performance degradation in pipeline (async embedding generation)

## Next Steps

Once this foundation is in place, proceed to:
- **02-semantic-execution-search.md** - Build search functionality
- **03-few-shot-learning-system.md** - Extract examples from search results

