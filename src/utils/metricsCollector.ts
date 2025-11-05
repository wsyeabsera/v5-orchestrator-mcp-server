import { PerformanceMetrics, OrchestratorExecution, ConfidenceScore } from '../models/index.js';
import { logger } from './logger.js';

/**
 * Calculate latency from timestamps
 */
function calculateLatency(timestamps: {
  thoughtStarted?: Date;
  thoughtCompleted?: Date;
  planStarted?: Date;
  planCompleted?: Date;
  executionStarted?: Date;
  executionCompleted?: Date;
  summaryStarted?: Date;
  summaryCompleted?: Date;
}, startedAt: Date, completedAt?: Date): {
  total: number;
  thought?: number;
  plan?: number;
  execution?: number;
  summary?: number;
} {
  const latency: any = {
    total: completedAt ? completedAt.getTime() - startedAt.getTime() : 0,
  };

  if (timestamps.thoughtStarted && timestamps.thoughtCompleted) {
    latency.thought = timestamps.thoughtCompleted.getTime() - timestamps.thoughtStarted.getTime();
  }

  if (timestamps.planStarted && timestamps.planCompleted) {
    latency.plan = timestamps.planCompleted.getTime() - timestamps.planStarted.getTime();
  }

  if (timestamps.executionStarted && timestamps.executionCompleted) {
    latency.execution = timestamps.executionCompleted.getTime() - timestamps.executionStarted.getTime();
  }

  if (timestamps.summaryStarted && timestamps.summaryCompleted) {
    latency.summary = timestamps.summaryCompleted.getTime() - timestamps.summaryStarted.getTime();
  }

  return latency;
}

/**
 * Extract confidence scores from confidence score records
 */
async function extractConfidenceScores(executionId: string): Promise<{
  thought?: number;
  plan?: number;
  execution?: number;
  summary?: number;
  overall?: number;
}> {
  try {
    const scores = await ConfidenceScore.find({ executionId }).sort({ phase: 1 });
    
    const confidence: any = {};
    
    for (const score of scores) {
      if (score.phase === 'thought' && score.scores.thought) {
        confidence.thought = score.scores.thought;
      }
      if (score.phase === 'plan' && score.scores.plan) {
        confidence.plan = score.scores.plan;
      }
      if (score.phase === 'execution' && score.scores.execution) {
        confidence.execution = score.scores.execution;
      }
      if (score.phase === 'summary' && score.scores.summary) {
        confidence.summary = score.scores.summary;
      }
      if (score.phase === 'completed' && score.scores.overall) {
        confidence.overall = score.scores.overall;
      }
    }

    return confidence;
  } catch (error: any) {
    logger.error(`[extractConfidenceScores] Error extracting confidence scores:`, error);
    return {};
  }
}

/**
 * Determine execution status
 */
function determineStatus(execution: any): 'success' | 'failure' | 'timeout' | 'error' {
  if (execution.status === 'completed' && execution.executionCode === 'ORCHESTRATION_SUCCESS') {
    return 'success';
  }
  if (execution.status === 'failed') {
    if (execution.executionCode === 'ORCHESTRATION_TIMEOUT') {
      return 'timeout';
    }
    return 'error';
  }
  return 'failure';
}

/**
 * Collect and store performance metrics for an execution
 */
export async function collectMetrics(executionId: string): Promise<boolean> {
  try {
    const execution = await OrchestratorExecution.findById(executionId);
    if (!execution) {
      logger.warn(`[collectMetrics] Execution not found: ${executionId}`);
      return false;
    }

    // Check if metrics already exist
    const existing = await PerformanceMetrics.findOne({ executionId });
    if (existing) {
      logger.debug(`[collectMetrics] Metrics already exist for execution: ${executionId}`);
      return true;
    }

    // Calculate latency
    const latency = calculateLatency(
      execution.timestamps || {},
      execution.startedAt,
      execution.completedAt
    );

    // Extract confidence scores
    const confidence = await extractConfidenceScores(executionId);

    // Determine status
    const status = determineStatus(execution);

    // Extract token usage from results if available (would need to be passed from API calls)
    // For now, we'll leave this empty as it requires integration with API response tracking
    const tokenUsage = undefined;
    const apiCalls = undefined;
    const cost = undefined;

    // Create performance metrics
    await PerformanceMetrics.create({
      executionId,
      orchestratorId: execution.orchestratorId,
      execution: {
        status,
        latency,
      },
      resources: {
        tokenUsage,
        apiCalls,
        cost,
      },
      quality: {
        // Quality metrics would be calculated separately or provided
        // For now, leave empty
      },
      confidence,
      timestamp: execution.completedAt || execution.startedAt,
    });

    logger.info(`[collectMetrics] Collected metrics for execution`, {
      executionId,
      status,
      totalLatency: latency.total,
    });

    return true;
  } catch (error: any) {
    logger.error(`[collectMetrics] Error collecting metrics:`, error);
    return false;
  }
}

/**
 * Update metrics with additional data (e.g., token usage, cost)
 */
export async function updateMetrics(
  executionId: string,
  updates: {
    tokenUsage?: { input?: number; output?: number; total?: number };
    apiCalls?: number;
    cost?: number;
    quality?: {
      outputCompleteness?: number;
      outputRelevance?: number;
      outputAccuracy?: number;
      phaseQuality?: {
        thought?: number;
        plan?: number;
        execution?: number;
        summary?: number;
      };
    };
  }
): Promise<boolean> {
  try {
    const metrics = await PerformanceMetrics.findOne({ executionId });
    if (!metrics) {
      logger.warn(`[updateMetrics] Metrics not found for execution: ${executionId}`);
      return false;
    }

    const updateData: any = {};

    if (updates.tokenUsage || updates.apiCalls || updates.cost) {
      updateData.resources = metrics.resources || {};
      if (updates.tokenUsage) {
        updateData.resources.tokenUsage = updates.tokenUsage;
      }
      if (updates.apiCalls !== undefined) {
        updateData.resources.apiCalls = updates.apiCalls;
      }
      if (updates.cost !== undefined) {
        updateData.resources.cost = updates.cost;
      }
    }

    if (updates.quality) {
      updateData.quality = { ...metrics.quality, ...updates.quality };
    }

    await PerformanceMetrics.findByIdAndUpdate(metrics._id, updateData);

    logger.info(`[updateMetrics] Updated metrics for execution`, {
      executionId,
      updates: Object.keys(updates),
    });

    return true;
  } catch (error: any) {
    logger.error(`[updateMetrics] Error updating metrics:`, error);
    return false;
  }
}

