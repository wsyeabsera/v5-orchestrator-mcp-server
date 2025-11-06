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

