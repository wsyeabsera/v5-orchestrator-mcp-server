import { z } from 'zod';
import { zodToJsonSchema } from 'zod-to-json-schema';
import { ConfidenceScore, OrchestratorExecution } from '../models/index.js';
import {
  createSuccessResponse,
  createErrorResponse,
  handleToolError,
} from '../utils/toolHelpers.js';
import { logger } from '../utils/logger.js';

// Define schemas
const storeConfidenceScoreSchema = z.object({
  executionId: z.string().describe('Execution ID'),
  phase: z.enum(['thought', 'plan', 'execution', 'summary', 'completed']).describe('Phase of execution'),
  scores: z.object({
    thought: z.number().min(0).max(100).optional().describe('Thought phase confidence (0-100)'),
    plan: z.number().min(0).max(100).optional().describe('Plan phase confidence (0-100)'),
    execution: z.number().min(0).max(100).optional().describe('Execution phase confidence (0-100)'),
    summary: z.number().min(0).max(100).optional().describe('Summary phase confidence (0-100)'),
    overall: z.number().min(0).max(100).optional().describe('Overall confidence (0-100)'),
  }).describe('Confidence scores'),
  agentConfigId: z.string().optional().describe('Agent config ID that generated this score'),
  reasoning: z.string().optional().describe('Optional reasoning from agent'),
});

const getConfidenceScoresSchema = z.object({
  executionId: z.string().optional().describe('Execution ID to filter by'),
  orchestratorId: z.string().optional().describe('Orchestrator ID to filter by'),
  phase: z.enum(['thought', 'plan', 'execution', 'summary', 'completed']).optional().describe('Phase to filter by'),
  startDate: z.string().optional().describe('Start date (ISO 8601 format)'),
  endDate: z.string().optional().describe('End date (ISO 8601 format)'),
  limit: z.number().optional().default(50).describe('Maximum number of results'),
  skip: z.number().optional().default(0).describe('Number of results to skip'),
});

const analyzeConfidenceCalibrationSchema = z.object({
  orchestratorId: z.string().optional().describe('Orchestrator ID to analyze'),
  startDate: z.string().optional().describe('Start date (ISO 8601 format)'),
  endDate: z.string().optional().describe('End date (ISO 8601 format)'),
  phase: z.enum(['thought', 'plan', 'execution', 'summary', 'completed']).optional().describe('Phase to analyze'),
});

export const confidenceTools = {
  store_confidence_score: {
    description: 'Store confidence score for an execution phase',
    inputSchema: zodToJsonSchema(storeConfidenceScoreSchema, { $refStrategy: 'none' }),
    handler: async (args: z.infer<typeof storeConfidenceScoreSchema>) => {
      try {
        const validatedArgs = storeConfidenceScoreSchema.parse(args);
        
        // Verify execution exists
        const execution = await OrchestratorExecution.findById(validatedArgs.executionId);
        if (!execution) {
          return createErrorResponse(`Execution not found: ${validatedArgs.executionId}`);
        }

        // Create confidence score
        const confidenceScore = await ConfidenceScore.create({
          executionId: validatedArgs.executionId,
          orchestratorId: execution.orchestratorId,
          scores: validatedArgs.scores,
          phase: validatedArgs.phase,
          agentConfigId: validatedArgs.agentConfigId,
          reasoning: validatedArgs.reasoning,
          reportedAt: new Date(),
        });

        logger.info(`[store_confidence_score] Stored confidence score`, {
          executionId: validatedArgs.executionId,
          phase: validatedArgs.phase,
          scores: validatedArgs.scores,
        });

        return createSuccessResponse(confidenceScore);
      } catch (error: any) {
        return handleToolError(error, 'storing confidence score');
      }
    },
  },

  get_confidence_scores: {
    description: 'Retrieve confidence scores with optional filters',
    inputSchema: zodToJsonSchema(getConfidenceScoresSchema, { $refStrategy: 'none' }),
    handler: async (args: z.infer<typeof getConfidenceScoresSchema>) => {
      try {
        const validatedArgs = getConfidenceScoresSchema.parse(args);
        const filter: any = {};

        if (validatedArgs.executionId) {
          filter.executionId = validatedArgs.executionId;
        }
        if (validatedArgs.orchestratorId) {
          filter.orchestratorId = validatedArgs.orchestratorId;
        }
        if (validatedArgs.phase) {
          filter.phase = validatedArgs.phase;
        }
        if (validatedArgs.startDate || validatedArgs.endDate) {
          filter.reportedAt = {};
          if (validatedArgs.startDate) {
            filter.reportedAt.$gte = new Date(validatedArgs.startDate);
          }
          if (validatedArgs.endDate) {
            filter.reportedAt.$lte = new Date(validatedArgs.endDate);
          }
        }

        const scores = await ConfidenceScore.find(filter)
          .sort({ reportedAt: -1 })
          .limit(validatedArgs.limit)
          .skip(validatedArgs.skip);

        return createSuccessResponse({
          total: scores.length,
          scores,
        });
      } catch (error: any) {
        return handleToolError(error, 'getting confidence scores');
      }
    },
  },

  analyze_confidence_calibration: {
    description: 'Analyze how well confidence scores predict actual outcomes',
    inputSchema: zodToJsonSchema(analyzeConfidenceCalibrationSchema, { $refStrategy: 'none' }),
    handler: async (args: z.infer<typeof analyzeConfidenceCalibrationSchema>) => {
      try {
        const validatedArgs = analyzeConfidenceCalibrationSchema.parse(args);
        const filter: any = {};

        if (validatedArgs.orchestratorId) {
          filter.orchestratorId = validatedArgs.orchestratorId;
        }
        if (validatedArgs.phase) {
          filter.phase = validatedArgs.phase;
        }
        if (validatedArgs.startDate || validatedArgs.endDate) {
          filter.reportedAt = {};
          if (validatedArgs.startDate) {
            filter.reportedAt.$gte = new Date(validatedArgs.startDate);
          }
          if (validatedArgs.endDate) {
            filter.reportedAt.$lte = new Date(validatedArgs.endDate);
          }
        }

        // Get confidence scores with calibration data
        const scores = await ConfidenceScore.find({
          ...filter,
          'calibration.actualOutcome': { $exists: true },
        }).populate('executionId');

        if (scores.length === 0) {
          return createSuccessResponse({
            message: 'No calibration data available',
            totalScores: 0,
          });
        }

        // Calculate calibration metrics
        let totalAccuracy = 0;
        let overconfidentCount = 0;
        let underconfidentCount = 0;
        let successWithHighConfidence = 0;
        let failureWithHighConfidence = 0;
        let successWithLowConfidence = 0;
        let failureWithLowConfidence = 0;

        for (const score of scores) {
          if (score.calibration?.accuracy !== undefined) {
            totalAccuracy += score.calibration.accuracy;
          }
          if (score.calibration?.overconfident) {
            overconfidentCount++;
          }
          if (score.calibration?.underconfident) {
            underconfidentCount++;
          }

          const overallScore = score.scores.overall || 0;
          const outcome = score.calibration?.actualOutcome;

          if (outcome === 'success' && overallScore >= 70) {
            successWithHighConfidence++;
          } else if (outcome === 'failure' && overallScore >= 70) {
            failureWithHighConfidence++;
          } else if (outcome === 'success' && overallScore < 70) {
            successWithLowConfidence++;
          } else if (outcome === 'failure' && overallScore < 70) {
            failureWithLowConfidence++;
          }
        }

        const averageAccuracy = totalAccuracy / scores.length;
        const overconfidenceRate = (overconfidentCount / scores.length) * 100;
        const underconfidenceRate = (underconfidentCount / scores.length) * 100;

        return createSuccessResponse({
          totalScores: scores.length,
          calibration: {
            averageAccuracy,
            overconfidenceRate,
            underconfidenceRate,
          },
          distribution: {
            successWithHighConfidence,
            failureWithHighConfidence,
            successWithLowConfidence,
            failureWithLowConfidence,
          },
        });
      } catch (error: any) {
        return handleToolError(error, 'analyzing confidence calibration');
      }
    },
  },
};

