import { z } from 'zod';
import { zodToJsonSchema } from 'zod-to-json-schema';
import { Orchestrator, OrchestratorExecution } from '../models/index.js';
import {
  runOrchestratorPipeline,
  OrchestratorConfig,
} from '../utils/orchestratorPipeline.js';
import {
  createSuccessResponse,
  createErrorResponse,
  handleToolError,
} from '../utils/toolHelpers.js';
import { logger } from '../utils/logger.js';
import { classifyQuery } from '../services/queryClassifier.js';
import { enhancePrompt, getBasePrompt } from '../services/promptEnhancer.js';
import { sendSSEComplete, sendSSEEvent, OrchestratorEventType } from '../utils/orchestratorStreamer.js';

// Define schemas
const createOrchestratorSchema = z.object({
  name: z.string().describe('Orchestrator name'),
  description: z.string().optional().describe('Orchestrator description'),
  status: z.string().optional().describe('Orchestrator status'),
  config: z.record(z.any()).optional().describe('Orchestrator configuration object'),
});

const getOrchestratorSchema = z.object({
  id: z.string().describe('Orchestrator ID'),
});

const listOrchestratorsSchema = z.object({
  name: z.string().optional().describe('Filter by name (partial match)'),
  status: z.string().optional().describe('Filter by status'),
});

const updateOrchestratorSchema = z.object({
  id: z.string().describe('Orchestrator ID'),
  name: z.string().optional().describe('Orchestrator name'),
  description: z.string().optional().describe('Orchestrator description'),
  status: z.string().optional().describe('Orchestrator status'),
  config: z.record(z.any()).optional().describe('Orchestrator configuration object'),
});

const deleteOrchestratorSchema = z.object({
  id: z.string().describe('Orchestrator ID'),
});

const executeOrchestrationSchema = z.object({
      orchestratorId: z.string().describe('Orchestrator ID'),
      userQuery: z.string().describe('User query to execute'),
      conversationHistory: z
        .array(
          z.object({
            role: z.enum(['user', 'assistant', 'system']),
            content: z.string(),
          })
        )
        .optional()
        .describe('Previous conversation history for context'),
      stream: z.boolean().optional().default(true).describe('Whether to use streaming (default: true, can be set to false for non-streaming)'),
      summaryFormat: z.enum(['brief', 'detailed', 'technical']).optional().default('detailed').describe('Summary format: brief, detailed, or technical'),
    });

export const orchestratorTools = {
  create_orchestrator: {
    description: 'Create a new orchestrator',
    inputSchema: zodToJsonSchema(createOrchestratorSchema, { $refStrategy: 'none' }),
    handler: async (args: z.infer<typeof createOrchestratorSchema>) => {
      try {
        const validatedArgs = createOrchestratorSchema.parse(args);
        const orchestrator = await Orchestrator.create(validatedArgs);
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(orchestrator, null, 2),
            },
          ],
        };
      } catch (error: any) {
        return {
          content: [
            {
              type: 'text',
              text: `Error creating orchestrator: ${error.message}`,
            },
          ],
          isError: true,
        };
      }
    },
  },

  get_orchestrator: {
    description: 'Get an orchestrator by ID',
    inputSchema: zodToJsonSchema(getOrchestratorSchema, { $refStrategy: 'none' }),
    handler: async (args: z.infer<typeof getOrchestratorSchema>) => {
      const validatedArgs = getOrchestratorSchema.parse(args);
      try {
        const orchestrator = await Orchestrator.findById(validatedArgs.id);
        if (!orchestrator) {
          return {
            content: [
              {
                type: 'text',
                text: 'Orchestrator not found',
              },
            ],
            isError: true,
          };
        }
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(orchestrator, null, 2),
            },
          ],
        };
      } catch (error: any) {
        return {
          content: [
            {
              type: 'text',
              text: `Error getting orchestrator: ${error.message}`,
            },
          ],
          isError: true,
        };
      }
    },
  },

  list_orchestrators: {
    description: 'List all orchestrators with optional filters',
    inputSchema: zodToJsonSchema(listOrchestratorsSchema, { $refStrategy: 'none' }),
    handler: async (args: z.infer<typeof listOrchestratorsSchema>) => {
      const validatedArgs = listOrchestratorsSchema.parse(args);
      try {
        const filter: any = {};
        if (validatedArgs.name) filter.name = { $regex: validatedArgs.name, $options: 'i' };
        if (validatedArgs.status) filter.status = validatedArgs.status;

        const orchestrators = await Orchestrator.find(filter);
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(orchestrators, null, 2),
            },
          ],
        };
      } catch (error: any) {
        return {
          content: [
            {
              type: 'text',
              text: `Error listing orchestrators: ${error.message}`,
            },
          ],
          isError: true,
        };
      }
    },
  },

  update_orchestrator: {
    description: 'Update an orchestrator by ID',
    inputSchema: zodToJsonSchema(updateOrchestratorSchema, { $refStrategy: 'none' }),
    handler: async (args: z.infer<typeof updateOrchestratorSchema>) => {
      const validatedArgs = updateOrchestratorSchema.parse(args);
      try {
        const updateData: any = {};
        if (validatedArgs.name !== undefined) updateData.name = validatedArgs.name;
        if (validatedArgs.description !== undefined) updateData.description = validatedArgs.description;
        if (validatedArgs.status !== undefined) updateData.status = validatedArgs.status;
        if (validatedArgs.config !== undefined) updateData.config = validatedArgs.config;

        const orchestrator = await Orchestrator.findByIdAndUpdate(validatedArgs.id, updateData, { new: true });
        if (!orchestrator) {
          return {
            content: [
              {
                type: 'text',
                text: 'Orchestrator not found',
              },
            ],
            isError: true,
          };
        }
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(orchestrator, null, 2),
            },
          ],
        };
      } catch (error: any) {
        return {
          content: [
            {
              type: 'text',
              text: `Error updating orchestrator: ${error.message}`,
            },
          ],
          isError: true,
        };
      }
    },
  },

  delete_orchestrator: {
    description: 'Delete an orchestrator by ID',
    inputSchema: zodToJsonSchema(deleteOrchestratorSchema, { $refStrategy: 'none' }),
    handler: async (args: z.infer<typeof deleteOrchestratorSchema>) => {
      const validatedArgs = deleteOrchestratorSchema.parse(args);
      try {
        const orchestrator = await Orchestrator.findByIdAndDelete(validatedArgs.id);
        if (!orchestrator) {
          return {
            content: [
              {
                type: 'text',
                text: 'Orchestrator not found',
              },
            ],
            isError: true,
          };
        }
        return {
          content: [
            {
              type: 'text',
              text: `Orchestrator deleted successfully: ${orchestrator.name}`,
            },
          ],
        };
      } catch (error: any) {
        return {
          content: [
            {
              type: 'text',
              text: `Error deleting orchestrator: ${error.message}`,
            },
          ],
          isError: true,
        };
      }
    },
  },

  execute_orchestration: {
    description: 'Execute an orchestrator with a user query, running through thought, plan, execute, and summary phases. Streams results by default.',
    inputSchema: zodToJsonSchema(executeOrchestrationSchema, { $refStrategy: 'none' }),
    handler: async (args: z.infer<typeof executeOrchestrationSchema>, res?: any) => {
      try {
        const validatedArgs = executeOrchestrationSchema.parse(args);

        // Get orchestrator
        const orchestrator = await Orchestrator.findById(validatedArgs.orchestratorId);
        if (!orchestrator) {
          return createErrorResponse(`Orchestrator not found: ${validatedArgs.orchestratorId}`);
        }

        // Validate config
        const config = orchestrator.config as OrchestratorConfig;
        if (
          !config?.agentConfigs ||
          !config.agentConfigs.thought ||
          !config.agentConfigs.plan ||
          !config.agentConfigs.execute ||
          !config.agentConfigs.summary
        ) {
          return createErrorResponse(
            'Orchestrator config is missing required agentConfigs (thought, plan, execute, summary)'
          );
        }

        // Set default timeouts if not configured
        const timeouts = {
          thought: config.timeouts?.thought || 60000,
          plan: config.timeouts?.plan || 60000,
          execute: config.timeouts?.execute || 300000,
          summary: config.timeouts?.summary || 60000,
          polling: config.timeouts?.polling || 2000,
        };

        const orchestratorConfig: OrchestratorConfig = {
          agentConfigs: config.agentConfigs,
          timeouts,
          errorHandling: config.errorHandling || 'fail',
          maxRetries: config.maxRetries || 0,
          enableMemory: config.enableMemory || false,
        };

        // Create execution record
        const execution = await OrchestratorExecution.create({
          orchestratorId: orchestrator._id,
          userQuery: validatedArgs.userQuery,
          conversationHistory: validatedArgs.conversationHistory || [],
          status: 'pending',
          results: {},
          timestamps: {},
        });

        const executionId = execution._id ? execution._id.toString() : String(execution._id);
        logger.info(`[execute_orchestration] Created execution`, {
          executionId,
          orchestratorId: validatedArgs.orchestratorId,
          stream: validatedArgs.stream,
        });

        // If streaming (res is provided), stream directly to response
        if (res && validatedArgs.stream) {
          try {
            // Run pipeline and stream results directly
            const result = await runOrchestratorPipeline(
              executionId,
              orchestratorConfig,
              validatedArgs.userQuery,
              validatedArgs.conversationHistory || [],
              res, // Pass response stream for direct streaming
              validatedArgs.summaryFormat || 'detailed' // Pass summary format
            );

            // Get updated execution for final result
            const updatedExecution = await OrchestratorExecution.findById(execution._id);
            
            // Send final completion event
            sendSSEComplete(
              res,
              executionId,
              result.executionCode,
              result.executionMessage,
              {
                executionId,
                orchestratorId: validatedArgs.orchestratorId,
                status: updatedExecution?.status || 'completed',
                results: result.results || updatedExecution?.results,
                thoughtId: updatedExecution?.thoughtId,
                planId: updatedExecution?.planId,
                taskId: updatedExecution?.taskId,
              }
            );
          } catch (error: any) {
            // Send error via SSE
            sendSSEEvent(res, OrchestratorEventType.ERROR, {
              error: error.message || String(error),
              executionId,
              timestamp: new Date().toISOString(),
            });
          }
          
          // No return - streaming is handled via res
          return;
        }

        // Non-streaming: run pipeline and return final result
        const result = await runOrchestratorPipeline(
          executionId,
          orchestratorConfig,
          validatedArgs.userQuery,
          validatedArgs.conversationHistory || [],
          undefined, // No streaming
          validatedArgs.summaryFormat || 'detailed' // Pass summary format
        );

        // Get updated execution
        const updatedExecution = await OrchestratorExecution.findById(execution._id);

        return createSuccessResponse({
          executionId,
          orchestratorId: validatedArgs.orchestratorId,
          status: updatedExecution?.status || 'completed',
          executionCode: result.executionCode,
          executionMessage: result.executionMessage,
          results: result.results || updatedExecution?.results,
          thoughtId: updatedExecution?.thoughtId,
          planId: updatedExecution?.planId,
          taskId: updatedExecution?.taskId,
        });
      } catch (error: any) {
        return handleToolError(error, 'executing orchestration');
      }
    },
  },

  classify_query: {
    description: 'Classify a user query and get optimal config recommendations',
    inputSchema: zodToJsonSchema(z.object({
      query: z.string().describe('User query to classify'),
      orchestratorId: z.string().describe('Orchestrator ID'),
    }), { $refStrategy: 'none' }),
    handler: async (args: { query: string; orchestratorId: string }) => {
      try {
        const classification = await classifyQuery(args.query, args.orchestratorId);
        return createSuccessResponse(classification);
      } catch (error: any) {
        return handleToolError(error, 'classifying query');
      }
    },
  },

  enhance_prompt: {
    description: 'Enhance a system prompt with context and examples',
    inputSchema: zodToJsonSchema(z.object({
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
    }), { $refStrategy: 'none' }),
    handler: async (args: {
      basePrompt: string;
      userQuery: string;
      orchestratorId: string;
      phase: 'thought' | 'plan' | 'execution' | 'summary';
      options?: {
        includeFewShot?: boolean;
        includeContext?: boolean;
        maxFewShotExamples?: number;
        useMetaPrompting?: boolean;
      };
    }) => {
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
};

