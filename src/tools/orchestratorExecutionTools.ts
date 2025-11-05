import { z } from 'zod';
import { zodToJsonSchema } from 'zod-to-json-schema';
import { OrchestratorExecution } from '../models/index.js';
import { OrchestratorConfig } from '../utils/orchestratorPipeline.js';
import {
  createSuccessResponse,
  createErrorResponse,
  handleToolError,
} from '../utils/toolHelpers.js';
import { Orchestrator } from '../models/index.js';
import { logger } from '../utils/logger.js';

// Define schemas
const getOrchestrationSchema = z.object({
  id: z.string().describe('Execution ID'),
});

const listOrchestrationsSchema = z.object({
  orchestratorId: z.string().optional().describe('Filter by orchestrator ID'),
  status: z
    .enum(['pending', 'thought', 'planning', 'executing', 'paused', 'completed', 'failed'])
    .optional()
    .describe('Filter by status'),
  limit: z.number().optional().default(50).describe('Maximum number of results'),
  skip: z.number().optional().default(0).describe('Number of results to skip'),
});


export const orchestratorExecutionTools = {
  get_orchestration: {
    description: 'Get an orchestrator execution run by ID',
    inputSchema: zodToJsonSchema(getOrchestrationSchema, { $refStrategy: 'none' }),
    handler: async (args: z.infer<typeof getOrchestrationSchema>) => {
      try {
        const validatedArgs = getOrchestrationSchema.parse(args);
        const execution = await OrchestratorExecution.findById(validatedArgs.id);

        if (!execution) {
          return createErrorResponse(`Execution not found: ${validatedArgs.id}`);
        }

        return createSuccessResponse(execution);
      } catch (error: any) {
        return handleToolError(error, 'getting orchestration');
      }
    },
  },

  list_orchestrations: {
    description: 'List orchestrator execution runs with optional filters',
    inputSchema: zodToJsonSchema(listOrchestrationsSchema, { $refStrategy: 'none' }),
    handler: async (args: z.infer<typeof listOrchestrationsSchema>) => {
      try {
        const validatedArgs = listOrchestrationsSchema.parse(args);
        const filter: any = {};

        if (validatedArgs.orchestratorId) {
          filter.orchestratorId = validatedArgs.orchestratorId;
        }
        if (validatedArgs.status) {
          filter.status = validatedArgs.status;
        }

        const executions = await OrchestratorExecution.find(filter)
          .sort({ startedAt: -1 })
          .limit(validatedArgs.limit)
          .skip(validatedArgs.skip);

        return createSuccessResponse({
          total: executions.length,
          executions,
        });
      } catch (error: any) {
        return handleToolError(error, 'listing orchestrations');
      }
    },
  },

  list_orchestration_executions: {
    description: 'List orchestration execution runs with optional filters',
    inputSchema: zodToJsonSchema(listOrchestrationsSchema, { $refStrategy: 'none' }),
    handler: async (args: z.infer<typeof listOrchestrationsSchema>) => {
      try {
        const validatedArgs = listOrchestrationsSchema.parse(args);
        const filter: any = {};

        if (validatedArgs.orchestratorId) {
          filter.orchestratorId = validatedArgs.orchestratorId;
        }
        if (validatedArgs.status) {
          filter.status = validatedArgs.status;
        }

        const executions = await OrchestratorExecution.find(filter)
          .sort({ startedAt: -1 })
          .limit(validatedArgs.limit)
          .skip(validatedArgs.skip);

        return createSuccessResponse({
          total: executions.length,
          executions,
        });
      } catch (error: any) {
        return handleToolError(error, 'listing orchestration executions');
      }
    },
  },

};

