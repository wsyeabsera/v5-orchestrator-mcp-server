import { z } from 'zod';
import { zodToJsonSchema } from 'zod-to-json-schema';
import { PerformanceMetrics, PerformanceBaseline, OrchestratorExecution } from '../models/index.js';
import {
  createSuccessResponse,
  createErrorResponse,
  handleToolError,
} from '../utils/toolHelpers.js';
import { logger } from '../utils/logger.js';
import { analyzeTrends, generatePerformanceReport } from '../utils/performanceAnalysis.js';

// Define schemas
const capturePerformanceMetricsSchema = z.object({
  executionId: z.string().describe('Execution ID'),
  metrics: z.object({
    execution: z.object({
      status: z.enum(['success', 'failure', 'timeout', 'error']).describe('Execution status'),
      latency: z.object({
        total: z.number().describe('Total execution time in ms'),
        thought: z.number().optional(),
        plan: z.number().optional(),
        execution: z.number().optional(),
        summary: z.number().optional(),
      }).describe('Latency metrics'),
    }).describe('Execution metrics'),
    resources: z.object({
      tokenUsage: z.object({
        input: z.number().optional(),
        output: z.number().optional(),
        total: z.number().optional(),
      }).optional(),
      apiCalls: z.number().optional(),
      cost: z.number().optional(),
    }).optional().describe('Resource usage'),
    quality: z.object({
      outputCompleteness: z.number().min(0).max(100).optional(),
      outputRelevance: z.number().min(0).max(100).optional(),
      outputAccuracy: z.number().min(0).max(100).optional(),
      phaseQuality: z.object({
        thought: z.number().min(0).max(100).optional(),
        plan: z.number().min(0).max(100).optional(),
        execution: z.number().min(0).max(100).optional(),
        summary: z.number().min(0).max(100).optional(),
      }).optional(),
    }).optional().describe('Quality metrics'),
    confidence: z.object({
      thought: z.number().min(0).max(100).optional(),
      plan: z.number().min(0).max(100).optional(),
      execution: z.number().min(0).max(100).optional(),
      summary: z.number().min(0).max(100).optional(),
      overall: z.number().min(0).max(100).optional(),
    }).optional().describe('Confidence metrics'),
    orchestratorVersion: z.string().optional(),
    agentConfigVersion: z.string().optional(),
  }).describe('Performance metrics'),
});

const getPerformanceMetricsSchema = z.object({
  executionId: z.string().optional().describe('Execution ID to filter by'),
  orchestratorId: z.string().optional().describe('Orchestrator ID to filter by'),
  agentConfigId: z.string().optional().describe('Agent config ID to filter by'),
  startDate: z.string().optional().describe('Start date (ISO 8601 format)'),
  endDate: z.string().optional().describe('End date (ISO 8601 format)'),
  limit: z.number().optional().default(50).describe('Maximum number of results'),
  skip: z.number().optional().default(0).describe('Number of results to skip'),
});

const analyzePerformanceTrendsSchema = z.object({
  orchestratorId: z.string().optional().describe('Orchestrator ID to analyze'),
  agentConfigId: z.string().optional().describe('Agent config ID to analyze'),
  metricType: z.enum(['successRate', 'latency', 'confidence', 'quality', 'cost']).optional().describe('Metric type to analyze'),
  startDate: z.string().optional().describe('Start date (ISO 8601 format)'),
  endDate: z.string().optional().describe('End date (ISO 8601 format)'),
});

const createPerformanceBaselineSchema = z.object({
  orchestratorId: z.string().describe('Orchestrator ID'),
  name: z.string().describe('Baseline name'),
  description: z.string().optional().describe('Baseline description'),
  startDate: z.string().describe('Start date (ISO 8601 format)'),
  endDate: z.string().describe('End date (ISO 8601 format)'),
});

const comparePerformanceSchema = z.object({
  orchestratorId: z.string().describe('Orchestrator ID'),
  baselineId: z.string().describe('Baseline ID to compare against'),
  startDate: z.string().optional().describe('Start date for comparison period (ISO 8601 format)'),
  endDate: z.string().optional().describe('End date for comparison period (ISO 8601 format)'),
});

const getPerformanceReportSchema = z.object({
  orchestratorId: z.string().optional().describe('Orchestrator ID'),
  startDate: z.string().optional().describe('Start date (ISO 8601 format)'),
  endDate: z.string().optional().describe('End date (ISO 8601 format)'),
  format: z.enum(['summary', 'detailed']).optional().default('summary').describe('Report format'),
});

export const performanceTools = {
  capture_performance_metrics: {
    description: 'Capture and store performance metrics for an execution',
    inputSchema: zodToJsonSchema(capturePerformanceMetricsSchema, { $refStrategy: 'none' }),
    handler: async (args: z.infer<typeof capturePerformanceMetricsSchema>) => {
      try {
        const validatedArgs = capturePerformanceMetricsSchema.parse(args);
        
        // Verify execution exists
        const execution = await OrchestratorExecution.findById(validatedArgs.executionId);
        if (!execution) {
          return createErrorResponse(`Execution not found: ${validatedArgs.executionId}`);
        }

        // Create performance metrics
        const metrics = await PerformanceMetrics.create({
          executionId: validatedArgs.executionId,
          orchestratorId: execution.orchestratorId,
          agentConfigId: validatedArgs.metrics.agentConfigVersion,
          execution: validatedArgs.metrics.execution,
          resources: validatedArgs.metrics.resources || {},
          quality: validatedArgs.metrics.quality || {},
          confidence: validatedArgs.metrics.confidence || {},
          timestamp: new Date(),
          orchestratorVersion: validatedArgs.metrics.orchestratorVersion,
          agentConfigVersion: validatedArgs.metrics.agentConfigVersion,
        });

        logger.info(`[capture_performance_metrics] Captured metrics`, {
          executionId: validatedArgs.executionId,
          status: validatedArgs.metrics.execution.status,
        });

        return createSuccessResponse(metrics);
      } catch (error: any) {
        return handleToolError(error, 'capturing performance metrics');
      }
    },
  },

  get_performance_metrics: {
    description: 'Retrieve performance metrics with optional filters',
    inputSchema: zodToJsonSchema(getPerformanceMetricsSchema, { $refStrategy: 'none' }),
    handler: async (args: z.infer<typeof getPerformanceMetricsSchema>) => {
      try {
        const validatedArgs = getPerformanceMetricsSchema.parse(args);
        const filter: any = {};

        if (validatedArgs.executionId) {
          filter.executionId = validatedArgs.executionId;
        }
        if (validatedArgs.orchestratorId) {
          filter.orchestratorId = validatedArgs.orchestratorId;
        }
        if (validatedArgs.agentConfigId) {
          filter.agentConfigId = validatedArgs.agentConfigId;
        }
        if (validatedArgs.startDate || validatedArgs.endDate) {
          filter.timestamp = {};
          if (validatedArgs.startDate) {
            filter.timestamp.$gte = new Date(validatedArgs.startDate);
          }
          if (validatedArgs.endDate) {
            filter.timestamp.$lte = new Date(validatedArgs.endDate);
          }
        }

        const metrics = await PerformanceMetrics.find(filter)
          .sort({ timestamp: -1 })
          .limit(validatedArgs.limit)
          .skip(validatedArgs.skip);

        return createSuccessResponse({
          total: metrics.length,
          metrics,
        });
      } catch (error: any) {
        return handleToolError(error, 'getting performance metrics');
      }
    },
  },

  analyze_performance_trends: {
    description: 'Analyze performance trends over time',
    inputSchema: zodToJsonSchema(analyzePerformanceTrendsSchema, { $refStrategy: 'none' }),
    handler: async (args: z.infer<typeof analyzePerformanceTrendsSchema>) => {
      try {
        const validatedArgs = analyzePerformanceTrendsSchema.parse(args);
        
        const startDate = validatedArgs.startDate ? new Date(validatedArgs.startDate) : undefined;
        const endDate = validatedArgs.endDate ? new Date(validatedArgs.endDate) : undefined;

        const trends = await analyzeTrends(
          validatedArgs.orchestratorId,
          validatedArgs.agentConfigId,
          validatedArgs.metricType,
          startDate,
          endDate
        );

        return createSuccessResponse(trends);
      } catch (error: any) {
        return handleToolError(error, 'analyzing performance trends');
      }
    },
  },

  create_performance_baseline: {
    description: 'Create a performance baseline from historical executions',
    inputSchema: zodToJsonSchema(createPerformanceBaselineSchema, { $refStrategy: 'none' }),
    handler: async (args: z.infer<typeof createPerformanceBaselineSchema>) => {
      try {
        const validatedArgs = createPerformanceBaselineSchema.parse(args);
        
        const startDate = new Date(validatedArgs.startDate);
        const endDate = new Date(validatedArgs.endDate);

        // Get all metrics in date range
        const metrics = await PerformanceMetrics.find({
          orchestratorId: validatedArgs.orchestratorId,
          timestamp: {
            $gte: startDate,
            $lte: endDate,
          },
        });

        if (metrics.length === 0) {
          return createErrorResponse('No metrics found in the specified date range');
        }

        // Calculate averages
        let successCount = 0;
        let totalLatency = 0;
        let totalConfidence = 0;
        let totalQuality = 0;
        let totalCost = 0;
        let costCount = 0;

        for (const metric of metrics) {
          if (metric.execution.status === 'success') {
            successCount++;
          }
          totalLatency += metric.execution.latency.total;
          if (metric.confidence.overall) {
            totalConfidence += metric.confidence.overall;
          }
          if (metric.quality.outputCompleteness) {
            totalQuality += metric.quality.outputCompleteness;
          }
          if (metric.resources.cost) {
            totalCost += metric.resources.cost;
            costCount++;
          }
        }

        const baselineMetrics = {
          averageSuccessRate: (successCount / metrics.length) * 100,
          averageLatency: totalLatency / metrics.length,
          averageConfidence: totalConfidence / metrics.length,
          averageQuality: totalQuality / metrics.length,
          averageCost: costCount > 0 ? totalCost / costCount : undefined,
        };

        const baseline = await PerformanceBaseline.create({
          orchestratorId: validatedArgs.orchestratorId,
          name: validatedArgs.name,
          description: validatedArgs.description,
          metrics: baselineMetrics,
          sampleSize: metrics.length,
          dateRange: {
            start: startDate,
            end: endDate,
          },
        });

        logger.info(`[create_performance_baseline] Created baseline`, {
          baselineId: baseline._id,
          orchestratorId: validatedArgs.orchestratorId,
          sampleSize: metrics.length,
        });

        return createSuccessResponse(baseline);
      } catch (error: any) {
        return handleToolError(error, 'creating performance baseline');
      }
    },
  },

  compare_performance: {
    description: 'Compare current performance to a baseline',
    inputSchema: zodToJsonSchema(comparePerformanceSchema, { $refStrategy: 'none' }),
    handler: async (args: z.infer<typeof comparePerformanceSchema>) => {
      try {
        const validatedArgs = comparePerformanceSchema.parse(args);
        
        // Get baseline
        const baseline = await PerformanceBaseline.findById(validatedArgs.baselineId);
        if (!baseline) {
          return createErrorResponse(`Baseline not found: ${validatedArgs.baselineId}`);
        }

        if (baseline.orchestratorId.toString() !== validatedArgs.orchestratorId) {
          return createErrorResponse('Baseline does not match orchestrator ID');
        }

        // Get current metrics
        const filter: any = {
          orchestratorId: validatedArgs.orchestratorId,
        };

        if (validatedArgs.startDate || validatedArgs.endDate) {
          filter.timestamp = {};
          if (validatedArgs.startDate) {
            filter.timestamp.$gte = new Date(validatedArgs.startDate);
          }
          if (validatedArgs.endDate) {
            filter.timestamp.$lte = new Date(validatedArgs.endDate);
          }
        } else {
          // Default to last 7 days
          const endDate = new Date();
          const startDate = new Date();
          startDate.setDate(startDate.getDate() - 7);
          filter.timestamp = {
            $gte: startDate,
            $lte: endDate,
          };
        }

        const currentMetrics = await PerformanceMetrics.find(filter);

        if (currentMetrics.length === 0) {
          return createErrorResponse('No current metrics found for comparison');
        }

        // Calculate current averages
        let successCount = 0;
        let totalLatency = 0;
        let totalConfidence = 0;
        let totalQuality = 0;
        let totalCost = 0;
        let costCount = 0;

        for (const metric of currentMetrics) {
          if (metric.execution.status === 'success') {
            successCount++;
          }
          totalLatency += metric.execution.latency.total;
          if (metric.confidence.overall) {
            totalConfidence += metric.confidence.overall;
          }
          if (metric.quality.outputCompleteness) {
            totalQuality += metric.quality.outputCompleteness;
          }
          if (metric.resources.cost) {
            totalCost += metric.resources.cost;
            costCount++;
          }
        }

        const currentAverages = {
          successRate: (successCount / currentMetrics.length) * 100,
          latency: totalLatency / currentMetrics.length,
          confidence: totalConfidence / currentMetrics.length,
          quality: totalQuality / currentMetrics.length,
          cost: costCount > 0 ? totalCost / costCount : undefined,
        };

        // Calculate improvements
        const improvements = {
          successRate: currentAverages.successRate - baseline.metrics.averageSuccessRate,
          latency: baseline.metrics.averageLatency - currentAverages.latency, // Lower is better
          confidence: currentAverages.confidence - baseline.metrics.averageConfidence,
          quality: currentAverages.quality - baseline.metrics.averageQuality,
          cost: baseline.metrics.averageCost && currentAverages.cost
            ? baseline.metrics.averageCost - currentAverages.cost // Lower is better
            : undefined,
        };

        return createSuccessResponse({
          baseline: baseline.metrics,
          current: currentAverages,
          improvements,
          sampleSize: currentMetrics.length,
          baselineSampleSize: baseline.sampleSize,
        });
      } catch (error: any) {
        return handleToolError(error, 'comparing performance');
      }
    },
  },

  get_performance_report: {
    description: 'Generate a comprehensive performance report',
    inputSchema: zodToJsonSchema(getPerformanceReportSchema, { $refStrategy: 'none' }),
    handler: async (args: z.infer<typeof getPerformanceReportSchema>) => {
      try {
        const validatedArgs = getPerformanceReportSchema.parse(args);
        
        const startDate = validatedArgs.startDate ? new Date(validatedArgs.startDate) : undefined;
        const endDate = validatedArgs.endDate ? new Date(validatedArgs.endDate) : undefined;

        const report = await generatePerformanceReport(
          validatedArgs.orchestratorId,
          validatedArgs.format === 'detailed' ? 'detailed' : 'summary',
          startDate,
          endDate
        );

        return createSuccessResponse(report);
      } catch (error: any) {
        return handleToolError(error, 'generating performance report');
      }
    },
  },
};

