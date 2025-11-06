import { PerformanceMetrics, OrchestratorExecution, ConfidenceScore } from '../models/index.js';
import { logger } from './logger.js';

/**
 * Calculate quality metrics from execution results
 */
function calculateQualityMetrics(execution: any): {
  outputCompleteness?: number;
  outputRelevance?: number;
  outputAccuracy?: number;
  phaseQuality?: {
    thought?: number;
    plan?: number;
    execution?: number;
    summary?: number;
  };
} {
  const quality: any = {};
  
  // Calculate output completeness based on whether all phases completed
  const phases = ['thought', 'plan', 'execution', 'summary'];
  const completedPhases = phases.filter(phase => {
    if (phase === 'thought') return !!execution.results?.thought;
    if (phase === 'plan') return !!execution.results?.plan;
    if (phase === 'execution') return !!execution.results?.execution;
    if (phase === 'summary') return !!execution.results?.summary;
    return false;
  });
  
  quality.outputCompleteness = (completedPhases.length / phases.length) * 100;
  
  // Calculate phase quality based on presence and structure
  quality.phaseQuality = {};
  
  if (execution.results?.thought) {
    const thought = execution.results.thought;
    let thoughtQuality = 50; // Base score
    if (thought.thoughts && Array.isArray(thought.thoughts) && thought.thoughts.length > 0) {
      thoughtQuality += 30; // Has structured thoughts
    }
    if (thought.recommendedTools && Array.isArray(thought.recommendedTools) && thought.recommendedTools.length > 0) {
      thoughtQuality += 20; // Has tool recommendations
    }
    quality.phaseQuality.thought = Math.min(100, thoughtQuality);
  }
  
  if (execution.results?.plan) {
    const plan = execution.results.plan;
    let planQuality = 50; // Base score
    if (plan.steps && Array.isArray(plan.steps) && plan.steps.length > 0) {
      planQuality += 30; // Has steps
    }
    if (plan.goal && typeof plan.goal === 'string' && plan.goal.length > 10) {
      planQuality += 20; // Has clear goal
    }
    quality.phaseQuality.plan = Math.min(100, planQuality);
  }
  
  if (execution.results?.execution) {
    const exec = execution.results.execution;
    let execQuality = 50; // Base score
    if (exec.status === 'completed') {
      execQuality += 40; // Completed successfully
    } else if (exec.status === 'in_progress') {
      execQuality += 20; // In progress
    }
    if (exec.stepOutputs && (typeof exec.stepOutputs === 'object' || Array.isArray(exec.stepOutputs))) {
      const stepCount = Array.isArray(exec.stepOutputs) 
        ? exec.stepOutputs.length 
        : Object.keys(exec.stepOutputs).length;
      if (stepCount > 0) {
        execQuality += 10; // Has step outputs
      }
    }
    quality.phaseQuality.execution = Math.min(100, execQuality);
  }
  
  if (execution.results?.summary) {
    const summary = execution.results.summary;
    let summaryQuality = 50; // Base score
    if (typeof summary === 'string' && summary.length > 50) {
      summaryQuality += 30; // Has substantial summary
    }
    if (typeof summary === 'string' && summary.length > 200) {
      summaryQuality += 20; // Has detailed summary
    }
    quality.phaseQuality.summary = Math.min(100, summaryQuality);
  }
  
  // Calculate overall relevance (simplified - could be enhanced with semantic analysis)
  // For now, base it on completeness and phase quality
  const avgPhaseQuality = Object.values(quality.phaseQuality).length > 0
    ? Object.values(quality.phaseQuality).reduce((sum: number, val: any) => sum + val, 0) / Object.values(quality.phaseQuality).length
    : 0;
  
  quality.outputRelevance = (quality.outputCompleteness * 0.5) + (avgPhaseQuality * 0.5);
  
  return quality;
}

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
    // Validate executionId
    if (!executionId || typeof executionId !== 'string') {
      logger.error(`[collectMetrics] Invalid executionId: ${executionId}`);
      return false;
    }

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

    logger.info(`[collectMetrics] Collecting metrics for execution: ${executionId}`, {
      status: execution.status,
      hasCompletedAt: !!execution.completedAt,
      hasTimestamps: !!execution.timestamps,
    });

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

    // Extract token usage and API calls from execution metrics if available
    const executionMetrics = (execution as any).metrics;
    const tokenUsage = executionMetrics?.tokenUsage ? {
      input: executionMetrics.tokenUsage.input || 0,
      output: executionMetrics.tokenUsage.output || 0,
      total: executionMetrics.tokenUsage.total || 0,
    } : undefined;
    
    const apiCalls = executionMetrics?.apiCalls || undefined;
    
    // Calculate cost based on token usage (rough estimates per 1M tokens)
    // These are approximate pricing - adjust based on actual provider/model
    let cost: number | undefined = undefined;
    if (tokenUsage && tokenUsage.total > 0) {
      // Default pricing estimates (per 1M tokens):
      // Input: $0.50-$3.00 depending on model
      // Output: $1.50-$15.00 depending on model
      // Using conservative estimates (GPT-4 level pricing)
      const inputCostPerMillion = 3.00;
      const outputCostPerMillion = 15.00;
      
      const inputCost = (tokenUsage.input / 1_000_000) * inputCostPerMillion;
      const outputCost = (tokenUsage.output / 1_000_000) * outputCostPerMillion;
      cost = inputCost + outputCost;
    }

    // Validate required fields before creating metrics
    if (!execution.orchestratorId) {
      logger.error(`[collectMetrics] Execution missing orchestratorId: ${executionId}`);
      return false;
    }

    // Create performance metrics
    const quality = calculateQualityMetrics(execution);
    
    try {
      const metricsData = {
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
        quality,
        confidence,
        timestamp: execution.completedAt || execution.startedAt || new Date(),
      };

      const createdMetrics = await PerformanceMetrics.create(metricsData);
      logger.info(`[collectMetrics] Created PerformanceMetrics`, {
        metricsId: createdMetrics._id,
        executionId,
        status,
      });
    } catch (createError: any) {
      logger.error(`[collectMetrics] Failed to create PerformanceMetrics:`, {
        executionId,
        error: createError.message,
        stack: createError.stack,
        metricsData: {
          hasExecutionId: !!executionId,
          hasOrchestratorId: !!execution.orchestratorId,
          status,
          hasLatency: !!latency,
        },
      });
      throw createError; // Re-throw to be caught by outer catch
    }

    logger.info(`[collectMetrics] Collected metrics for execution`, {
      executionId,
      status,
      totalLatency: latency.total,
      hasTokenUsage: !!tokenUsage,
      hasApiCalls: apiCalls !== undefined,
      hasCost: cost !== undefined,
      hasQuality: !!quality.outputCompleteness,
    });

    return true;
  } catch (error: any) {
    logger.error(`[collectMetrics] Error collecting metrics:`, {
      executionId,
      error: error.message,
      stack: error.stack,
    });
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

