import { z } from 'zod';
import { zodToJsonSchema } from 'zod-to-json-schema';
import {
  createSuccessResponse,
  handleToolError,
} from '../utils/toolHelpers.js';
import { logger } from '../utils/logger.js';
import {
  findSimilarExecutions,
  findSimilarSuccessfulExecutions,
  findSimilarFailedExecutions,
  findSimilarQueries,
} from '../services/searchService.js';
import {
  getSmartFewShotExamples,
} from '../services/fewShotService.js';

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

const extractFewShotExamplesSchema = z.object({
  query: z.string().describe('User query to find similar examples for'),
  phase: z.enum(['thought', 'plan', 'execution', 'summary']).describe('Which phase to extract examples for'),
  limit: z.number().optional().default(3).describe('Maximum number of examples'),
  orchestratorId: z.string().optional().describe('Filter by orchestrator ID'),
  minSimilarity: z.number().min(0).max(1).optional().default(0.7).describe('Minimum similarity threshold'),
  requireHighQuality: z.boolean().optional().default(false).describe('Only include high-quality examples'),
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
};

