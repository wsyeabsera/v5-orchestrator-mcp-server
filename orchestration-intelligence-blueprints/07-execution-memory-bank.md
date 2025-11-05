# Execution Memory Bank

## Overview

Store and retrieve execution "memories" - successful patterns and learnings - that can be used to enhance future executions.

## Goals

- Store execution memories with embeddings
- Retrieve relevant memories for similar queries
- Use memories to enhance prompts and configs
- Continuously update memory bank with new learnings

## Dependencies

- 01-vector-embeddings-foundation.md
- 02-semantic-execution-search.md
- 03-few-shot-learning-system.md

## Implementation

### 1. Memory Model

Create `src/models/ExecutionMemory.ts`:

```typescript
import mongoose, { Schema, Document, Types } from 'mongoose';

export interface IExecutionMemory extends Document {
  memoryId: string; // Unique memory ID
  orchestratorId: Types.ObjectId;
  
  // Memory content
  title: string;
  description: string;
  query: string; // Original query
  result: any; // Successful result
  summary?: string;
  
  // Memory metadata
  category: 'success' | 'pattern' | 'insight' | 'warning';
  tags: string[];
  confidence: number; // How reliable is this memory
  
  // Performance data
  performance: {
    successRate: number;
    avgConfidence: number;
    avgQuality: number;
    usageCount: number; // How many times this memory was used
    effectiveness: number; // How effective was this memory (0-100)
  };
  
  // Context
  context: {
    agentConfigs?: any;
    orchestratorConfig?: any;
    phase?: 'thought' | 'plan' | 'execution' | 'summary';
  };
  
  // Embedding reference
  embeddingId?: string; // Pinecone ID
  
  createdAt: Date;
  updatedAt: Date;
  lastUsed: Date;
}

const ExecutionMemorySchema = new Schema<IExecutionMemory>(
  {
    memoryId: { type: String, required: true, unique: true },
    orchestratorId: { type: Schema.Types.ObjectId, ref: 'Orchestrator', required: true },
    title: { type: String, required: true },
    description: { type: String, required: true },
    query: { type: String, required: true },
    result: { type: Schema.Types.Mixed, required: true },
    summary: String,
    category: {
      type: String,
      enum: ['success', 'pattern', 'insight', 'warning'],
      required: true,
    },
    tags: [String],
    confidence: { type: Number, min: 0, max: 100, default: 70 },
    performance: {
      successRate: { type: Number, min: 0, max: 100, default: 0 },
      avgConfidence: { type: Number, min: 0, max: 100, default: 0 },
      avgQuality: { type: Number, min: 0, max: 100, default: 0 },
      usageCount: { type: Number, default: 0 },
      effectiveness: { type: Number, min: 0, max: 100, default: 0 },
    },
    context: {
      agentConfigs: Schema.Types.Mixed,
      orchestratorConfig: Schema.Types.Mixed,
      phase: String,
    },
    embeddingId: String,
    lastUsed: { type: Date, default: Date.now },
  },
  {
    timestamps: true,
  }
);

ExecutionMemorySchema.index({ orchestratorId: 1, category: 1 });
ExecutionMemorySchema.index({ tags: 1 });
ExecutionMemorySchema.index({ 'performance.effectiveness': -1 });
ExecutionMemorySchema.index({ lastUsed: -1 });

export const ExecutionMemory = mongoose.model<IExecutionMemory>(
  'ExecutionMemory',
  ExecutionMemorySchema
);
```

### 2. Memory Service

Create `src/services/memoryService.ts`:

```typescript
import { ExecutionMemory } from '../models/ExecutionMemory.js';
import { generateEmbedding } from '../utils/embeddings.js';
import { upsertExecutionEmbedding } from '../utils/pinecone.js';
import { searchSimilarExecutions } from '../utils/pinecone.js';
import { logger } from '../utils/logger.js';

/**
 * Create a memory from a successful execution
 */
export async function createMemory(
  executionId: string,
  orchestratorId: string,
  category: 'success' | 'pattern' | 'insight' | 'warning',
  title: string,
  description: string,
  query: string,
  result: any,
  summary?: string,
  tags?: string[]
): Promise<string> {
  try {
    logger.info(`[MemoryService] Creating memory: ${title}`);
    
    const memoryId = `memory-${executionId}-${Date.now()}`;
    
    // Generate embedding
    const memoryText = `${title}\n${description}\n${query}\n${summary || ''}`;
    const embedding = await generateEmbedding(memoryText);
    
    // Store in Pinecone
    const embeddingId = `${memoryId}-combined`;
    await upsertExecutionEmbedding(
      memoryId,
      { combined: embedding },
      {
        orchestratorId,
        userQuery: query,
        status: 'completed',
        startedAt: new Date(),
      }
    );
    
    // Create memory document
    const memory = await ExecutionMemory.create({
      memoryId,
      orchestratorId,
      title,
      description,
      query,
      result,
      summary,
      category,
      tags: tags || [],
      confidence: 70, // Default confidence
      performance: {
        successRate: 0,
        avgConfidence: 0,
        avgQuality: 0,
        usageCount: 0,
        effectiveness: 0,
      },
      embeddingId,
    });
    
    logger.info(`[MemoryService] Created memory: ${memoryId}`);
    return memoryId;
  } catch (error: any) {
    logger.error('[MemoryService] Error creating memory:', error);
    throw error;
  }
}

/**
 * Retrieve relevant memories for a query
 */
export async function retrieveMemories(
  query: string,
  orchestratorId: string,
  limit: number = 5,
  filters?: {
    category?: 'success' | 'pattern' | 'insight' | 'warning';
    minConfidence?: number;
    minEffectiveness?: number;
    tags?: string[];
  }
): Promise<any[]> {
  try {
    logger.info(`[MemoryService] Retrieving memories for query: ${query.substring(0, 50)}...`);
    
    // Generate embedding for query
    const queryEmbedding = await generateEmbedding(query);
    
    // Search Pinecone
    const pineconeResults = await searchSimilarExecutions(
      queryEmbedding,
      limit * 2,
      {
        orchestratorId,
        status: 'completed',
        type: 'combined',
      }
    );
    
    // Filter by memory IDs
    const memoryIds = pineconeResults
      .map(r => r.executionId)
      .filter(id => id.startsWith('memory-'));
    
    // Fetch memory documents
    const memoryFilter: any = {
      memoryId: { $in: memoryIds },
      orchestratorId,
    };
    
    if (filters?.category) {
      memoryFilter.category = filters.category;
    }
    if (filters?.minConfidence) {
      memoryFilter.confidence = { $gte: filters.minConfidence };
    }
    if (filters?.minEffectiveness) {
      memoryFilter['performance.effectiveness'] = { $gte: filters.minEffectiveness };
    }
    if (filters?.tags && filters.tags.length > 0) {
      memoryFilter.tags = { $in: filters.tags };
    }
    
    const memories = await ExecutionMemory.find(memoryFilter)
      .sort({ 'performance.effectiveness': -1, lastUsed: -1 })
      .limit(limit);
    
    // Combine with similarity scores
    const memoryMap = new Map(memories.map(m => [m.memoryId, m]));
    const results = pineconeResults
      .filter(r => memoryMap.has(r.executionId))
      .slice(0, limit)
      .map(r => ({
        memory: memoryMap.get(r.executionId)!.toObject(),
        similarity: r.score,
      }));
    
    logger.info(`[MemoryService] Retrieved ${results.length} memories`);
    return results;
  } catch (error: any) {
    logger.error('[MemoryService] Error retrieving memories:', error);
    throw error;
  }
}

/**
 * Update memory effectiveness based on usage
 */
export async function updateMemoryEffectiveness(
  memoryId: string,
  success: boolean,
  confidence?: number,
  quality?: number
): Promise<void> {
  try {
    const memory = await ExecutionMemory.findOne({ memoryId });
    if (!memory) return;
    
    const perf = memory.performance;
    perf.usageCount += 1;
    
    // Update averages
    if (confidence !== undefined) {
      perf.avgConfidence = (perf.avgConfidence * (perf.usageCount - 1) + confidence) / perf.usageCount;
    }
    if (quality !== undefined) {
      perf.avgQuality = (perf.avgQuality * (perf.usageCount - 1) + quality) / perf.usageCount;
    }
    
    // Update success rate
    const currentSuccessCount = perf.successRate * (perf.usageCount - 1) / 100;
    perf.successRate = ((currentSuccessCount + (success ? 1 : 0)) / perf.usageCount) * 100;
    
    // Calculate effectiveness
    perf.effectiveness = (
      perf.successRate * 0.4 +
      perf.avgConfidence * 0.3 +
      perf.avgQuality * 0.3
    );
    
    memory.lastUsed = new Date();
    await memory.save();
    
    logger.debug(`[MemoryService] Updated memory effectiveness: ${memoryId} -> ${perf.effectiveness.toFixed(1)}%`);
  } catch (error: any) {
    logger.error('[MemoryService] Error updating memory effectiveness:', error);
  }
}
```

### 3. Memory Tools

Create `src/tools/memoryTools.ts`:

```typescript
import { z } from 'zod';
import { zodToJsonSchema } from 'zod-to-json-schema';
import {
  createSuccessResponse,
  handleToolError,
} from '../utils/toolHelpers.js';
import {
  createMemory,
  retrieveMemories,
} from '../services/memoryService.js';
import { ExecutionMemory } from '../models/ExecutionMemory.js';

const createMemorySchema = z.object({
  executionId: z.string(),
  orchestratorId: z.string(),
  category: z.enum(['success', 'pattern', 'insight', 'warning']),
  title: z.string(),
  description: z.string(),
  query: z.string(),
  result: z.any(),
  summary: z.string().optional(),
  tags: z.array(z.string()).optional(),
});

const retrieveMemoriesSchema = z.object({
  query: z.string(),
  orchestratorId: z.string(),
  limit: z.number().optional().default(5),
  category: z.enum(['success', 'pattern', 'insight', 'warning']).optional(),
  minConfidence: z.number().optional(),
  minEffectiveness: z.number().optional(),
  tags: z.array(z.string()).optional(),
});

export const memoryTools = {
  create_memory: {
    description: 'Create a memory from a successful execution',
    inputSchema: zodToJsonSchema(createMemorySchema, { $refStrategy: 'none' }),
    handler: async (args: z.infer<typeof createMemorySchema>) => {
      try {
        const memoryId = await createMemory(
          args.executionId,
          args.orchestratorId,
          args.category,
          args.title,
          args.description,
          args.query,
          args.result,
          args.summary,
          args.tags
        );
        
        return createSuccessResponse({ memoryId });
      } catch (error: any) {
        return handleToolError(error, 'creating memory');
      }
    },
  },
  
  retrieve_memories: {
    description: 'Retrieve relevant memories for a query',
    inputSchema: zodToJsonSchema(retrieveMemoriesSchema, { $refStrategy: 'none' }),
    handler: async (args: z.infer<typeof retrieveMemoriesSchema>) => {
      try {
        const results = await retrieveMemories(
          args.query,
          args.orchestratorId,
          args.limit,
          {
            category: args.category,
            minConfidence: args.minConfidence,
            minEffectiveness: args.minEffectiveness,
            tags: args.tags,
          }
        );
        
        return createSuccessResponse({
          total: results.length,
          memories: results.map(r => ({
            memoryId: r.memory.memoryId,
            title: r.memory.title,
            description: r.memory.description,
            query: r.memory.query,
            category: r.memory.category,
            similarity: r.similarity,
            effectiveness: r.memory.performance.effectiveness,
          })),
        });
      } catch (error: any) {
        return handleToolError(error, 'retrieving memories');
      }
    },
  },
  
  list_memories: {
    description: 'List all memories',
    inputSchema: zodToJsonSchema(z.object({
      orchestratorId: z.string().optional(),
      category: z.enum(['success', 'pattern', 'insight', 'warning']).optional(),
      limit: z.number().optional().default(50),
    }), { $refStrategy: 'none' }),
    handler: async (args: any) => {
      try {
        const filter: any = {};
        if (args.orchestratorId) filter.orchestratorId = args.orchestratorId;
        if (args.category) filter.category = args.category;
        
        const memories = await ExecutionMemory.find(filter)
          .sort({ 'performance.effectiveness': -1, lastUsed: -1 })
          .limit(args.limit || 50);
        
        return createSuccessResponse({
          total: memories.length,
          memories: memories.map(m => ({
            memoryId: m.memoryId,
            title: m.title,
            category: m.category,
            effectiveness: m.performance.effectiveness,
            usageCount: m.performance.usageCount,
          })),
        });
      } catch (error: any) {
        return handleToolError(error, 'listing memories');
      }
    },
  },
};
```

### 4. Integration with Prompt Enhancement

Update `src/services/promptEnhancer.ts`:

```typescript
import { retrieveMemories } from './memoryService.js';

// In enhancePrompt function:
const memories = await retrieveMemories(
  userQuery,
  orchestratorId,
  3,
  {
    category: 'success',
    minEffectiveness: 70,
  }
);

if (memories.length > 0) {
  const memoryText = `\n\n## Memory Bank Insights\n\n`;
  const memoryDetails = memories.map((m, index) => {
    return `**${m.memory.title}** (Effectiveness: ${m.memory.performance.effectiveness.toFixed(1)}%)\n` +
           `- ${m.memory.description}\n` +
           `- Similarity: ${(m.similarity * 100).toFixed(1)}%\n`;
  }).join('\n');
  
  enhancedPrompt += memoryText + memoryDetails;
}
```

## Testing

1. **Test memory creation**:
   - Create memories from successful executions
   - Verify embeddings are generated
   - Verify memories are stored

2. **Test memory retrieval**:
   - Retrieve memories for queries
   - Verify relevant memories are returned
   - Test filters work correctly

3. **Test effectiveness tracking**:
   - Update memory effectiveness
   - Verify effectiveness is calculated
   - Verify memories are sorted by effectiveness

## Success Criteria

- ✅ Memories are created from successful executions
- ✅ Relevant memories are retrieved for queries
- ✅ Memories enhance prompts effectively
- ✅ Effectiveness tracking improves memory selection

## Next Steps

Once memory bank is working, integrate with:
- **04-dynamic-prompt-enhancement.md** - Use memories in prompts
- **06-pattern-recognition-learning.md** - Store patterns as memories

