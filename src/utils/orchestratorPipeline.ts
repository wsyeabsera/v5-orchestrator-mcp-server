import { callMcpTool } from './mcpClient.js';
import { config } from '../config.js';
import { OrchestratorExecution, ConfidenceScore, PerformanceMetrics } from '../models/index.js';
import { logger } from './logger.js';
import {
  OrchestratorEventType,
  sendSSEEvent,
  sendSSEError,
  sendSSEComplete,
} from './orchestratorStreamer.js';
import { collectMetrics } from './metricsCollector.js';
import { generateExecutionEmbeddings } from '../services/embeddingService.js';
import { enhancePrompt, getBasePrompt } from '../services/promptEnhancer.js';
import { classifyQuery } from '../services/queryClassifier.js';
import { findSimilarExecutions } from '../services/searchService.js';
import { performanceTools } from '../tools/performanceTools.js';
import { createMemory } from '../services/memoryService.js';

/**
 * Execution status codes
 */
export enum ExecutionCode {
  ORCHESTRATION_SUCCESS = 'ORCHESTRATION_SUCCESS',
  ORCHESTRATION_FAILED = 'ORCHESTRATION_FAILED',
  ORCHESTRATION_TIMEOUT = 'ORCHESTRATION_TIMEOUT',
  ORCHESTRATION_PAUSED = 'ORCHESTRATION_PAUSED',
  ORCHESTRATION_CANCELLED = 'ORCHESTRATION_CANCELLED',
  // Phase-specific error codes
  EXECUTION_PHASE_ERROR = 'EXECUTION_PHASE_ERROR',
  SUMMARY_PHASE_ERROR = 'SUMMARY_PHASE_ERROR',
}

/**
 * Orchestrator configuration interface
 */
export interface OrchestratorConfig {
  agentConfigs: {
    thought: string;
    plan: string;
    execute: string;
    summary: string;
  };
  timeouts: {
    thought: number;
    plan: number;
    execute: number;
    summary: number;
    polling: number;
  };
  errorHandling?: 'fail' | 'retry' | 'refine';
  maxRetries?: number;
  enableMemory?: boolean;
}

/**
 * Extract confidence score from agent response
 */
function extractConfidenceScore(responseData: any, phase: 'thought' | 'plan' | 'execution' | 'summary'): {
  score?: number;
  scores?: any;
  reasoning?: string;
} {
  try {
    // Try various formats for confidence scores
    if (responseData.confidence !== undefined) {
      return { score: typeof responseData.confidence === 'number' ? responseData.confidence : undefined };
    }
    if (responseData.confidenceScore !== undefined) {
      return { score: typeof responseData.confidenceScore === 'number' ? responseData.confidenceScore : undefined };
    }
    if (responseData.scores) {
      return { scores: responseData.scores };
    }
    if (responseData.confidenceScores) {
      return { scores: responseData.confidenceScores };
    }
    
    // Check for nested confidence in thoughts array (thought phase)
    if (phase === 'thought' && responseData.thoughts && Array.isArray(responseData.thoughts)) {
      const thoughts = responseData.thoughts;
      if (thoughts.length > 0 && thoughts[0].confidence !== undefined) {
        const confidence = thoughts[0].confidence;
        // Convert to 0-100 scale if it's 0-1
        const score = typeof confidence === 'number' ? (confidence <= 1 ? confidence * 100 : confidence) : undefined;
        if (score !== undefined) {
          return { 
            score,
            reasoning: thoughts[0].reasoning || responseData.reasoning
          };
        }
      }
    }
    
    // Check for phase-specific confidence
    if (responseData[phase]?.confidence !== undefined) {
      const confidence = responseData[phase].confidence;
      const score = typeof confidence === 'number' ? (confidence <= 1 ? confidence * 100 : confidence) : undefined;
      return score !== undefined ? { score } : {};
    }
    
    // Check for reasoning
    const reasoning = responseData.reasoning || responseData.confidenceReasoning || responseData.explanation;
    
    return { reasoning };
  } catch (error: any) {
    logger.debug(`[extractConfidenceScore] Error extracting confidence:`, error);
    return {};
  }
}

/**
 * Store confidence score for a phase
 */
async function storeConfidenceScore(
  executionId: string,
  orchestratorId: any,
  phase: 'thought' | 'plan' | 'execution' | 'summary',
  responseData: any,
  agentConfigId?: string
): Promise<void> {
  try {
    const confidenceData = extractConfidenceScore(responseData, phase);
    
    if (!confidenceData.score && !confidenceData.scores) {
      // No confidence data found, skip
      return;
    }

    // Build scores object
    const scores: any = {};
    if (confidenceData.score) {
      scores[phase] = confidenceData.score;
    } else if (confidenceData.scores) {
      Object.assign(scores, confidenceData.scores);
    }

    // Only store if we have at least one score
    if (Object.keys(scores).length > 0) {
      await ConfidenceScore.create({
        executionId,
        orchestratorId,
        scores,
        phase,
        agentConfigId,
        reasoning: confidenceData.reasoning,
        reportedAt: new Date(),
      });

      logger.debug(`[storeConfidenceScore] Stored confidence for phase: ${phase}`, {
        executionId,
        phase,
        scores,
      });
    }
  } catch (error: any) {
    logger.warn(`[storeConfidenceScore] Error storing confidence score:`, error);
    // Don't throw - confidence scoring is non-critical
  }
}

/**
 * Run the orchestrator pipeline - simplified, just streams results
 */
export async function runOrchestratorPipeline(
  executionId: string,
  orchestratorConfig: OrchestratorConfig,
  userQuery: string,
  conversationHistory: Array<{ role: string; content: string }>,
  res?: any, // Optional SSE response stream for direct streaming
  summaryFormat: 'brief' | 'detailed' | 'technical' = 'detailed' // Summary format preference
): Promise<{
  success: boolean;
  executionCode: string;
  executionMessage: string;
  results?: any;
  error?: any;
}> {
  const execution = await OrchestratorExecution.findById(executionId);
  if (!execution) {
    throw new Error(`Execution not found: ${executionId}`);
  }

  // Track metrics during execution
  const executionMetrics = {
    apiCalls: 0,
    tokenUsage: {
      input: 0,
      output: 0,
      total: 0,
    },
    phaseMetrics: {
      thought: { apiCalls: 0, inputTokens: 0, outputTokens: 0 },
      plan: { apiCalls: 0, inputTokens: 0, outputTokens: 0 },
      execution: { apiCalls: 0, inputTokens: 0, outputTokens: 0 },
      summary: { apiCalls: 0, inputTokens: 0, outputTokens: 0 },
    },
  };

  // Helper function to estimate tokens (rough approximation: ~4 characters per token)
  const estimateTokens = (text: string): number => {
    if (!text) return 0;
    return Math.ceil(text.length / 4);
  };

  try {
    // Pre-fetch similar executions for context (Phase 4)
    logger.info(`[Orchestrator Pipeline] Pre-fetching similar executions for context`);
    const similarExecutions = await findSimilarExecutions(
      userQuery,
      5,
      {
        orchestratorId: execution.orchestratorId.toString(),
        status: 'completed',
        type: 'combined',
      }
    ).catch((error) => {
      logger.warn(`[Orchestrator Pipeline] Failed to pre-fetch similar executions:`, error);
      return [];
    });
    
    if (similarExecutions.length > 0) {
      logger.info(`[Orchestrator Pipeline] Found ${similarExecutions.length} similar executions for context`);
    }

    // Classify query before execution
    const classification = await classifyQuery(
      userQuery,
      execution.orchestratorId.toString()
    ).catch((error) => {
      logger.warn(`[Orchestrator Pipeline] Failed to classify query:`, error);
      return null;
    });
    
    // Store classification in execution
    if (classification) {
      await execution.updateOne({
        classification: {
          category: classification.category,
          complexity: classification.complexity,
          confidence: classification.confidence,
        },
      });
      
      logger.info(`[Orchestrator Pipeline] Query classified as: ${classification.category} (${classification.complexity})`);
      
      // Use suggested config if available
      if (classification.suggestedConfig?.agentConfigs) {
        orchestratorConfig.agentConfigs = {
          ...orchestratorConfig.agentConfigs,
          ...classification.suggestedConfig.agentConfigs,
        };
      }
    }
    
    // Phase 1: Generate Thoughts
    logger.info(`[Orchestrator Pipeline] Starting thought generation`, {
      executionId,
      userQuery,
      agentConfigId: orchestratorConfig.agentConfigs.thought,
    });
    
    // Update execution for history (not control flow)
    await execution.updateOne({
      status: 'thought',
      'timestamps.thoughtStarted': new Date(),
    });

    if (res) {
      sendSSEEvent(res, OrchestratorEventType.THOUGHT, {
        status: 'generating',
        executionId,
      });
    }

    // Enhance prompt for thought phase
    const thoughtBasePrompt = await getBasePrompt(
      orchestratorConfig.agentConfigs.thought,
      'thought'
    );
    
    const enhancedThoughtPrompt = await enhancePrompt(
      thoughtBasePrompt,
      userQuery,
      execution.orchestratorId.toString(),
      'thought',
      {
        includeFewShot: true,
        includeContext: true,
        maxFewShotExamples: 3,
        useMetaPrompting: true,
      }
    ).catch((error) => {
      logger.warn(`[Orchestrator Pipeline] Failed to enhance thought prompt:`, error);
      return thoughtBasePrompt; // Fallback to base prompt
    });

    logger.info(`[Orchestrator Pipeline] Calling generate_thoughts on agent server`, {
      executionId,
      serverUrl: config.agentMcpServerUrl,
      timeout: orchestratorConfig.timeouts.thought,
    });

    // Estimate input tokens for thought phase
    const thoughtInputText = `${enhancedThoughtPrompt}\n${userQuery}\n${JSON.stringify(conversationHistory)}`;
    executionMetrics.phaseMetrics.thought.inputTokens = estimateTokens(thoughtInputText);
    executionMetrics.apiCalls++;
    executionMetrics.phaseMetrics.thought.apiCalls++;

    const thoughtResult = await callMcpTool(
      config.agentMcpServerUrl,
      'generate_thoughts',
      {
        userQuery,
        agentConfigId: orchestratorConfig.agentConfigs.thought,
        conversationHistory,
        enableToolSearch: true,
        systemPrompt: enhancedThoughtPrompt,
      },
      { timeout: orchestratorConfig.timeouts.thought }
    );

    // Estimate output tokens for thought phase
    if (thoughtResult.success && thoughtResult.data) {
      const thoughtOutputText = JSON.stringify(thoughtResult.data);
      executionMetrics.phaseMetrics.thought.outputTokens = estimateTokens(thoughtOutputText);
    }

    logger.info(`[Orchestrator Pipeline] Thought generation result`, {
      executionId,
      success: thoughtResult.success,
      hasData: !!thoughtResult.data,
      dataType: typeof thoughtResult.data,
      error: thoughtResult.error?.message,
    });

    if (!thoughtResult.success || !thoughtResult.data) {
      logger.error(`[Orchestrator Pipeline] Thought generation failed`, {
        executionId,
        error: thoughtResult.error,
        data: thoughtResult.data,
      });
      throw new Error(
        `Thought generation failed: ${thoughtResult.error?.message || 'Unknown error'}`
      );
    }

    // Handle case where data might be a string (error message)
    if (typeof thoughtResult.data === 'string') {
      logger.error(`[Orchestrator Pipeline] Thought generation returned string instead of object`, {
        executionId,
        data: thoughtResult.data,
      });
      throw new Error(`Thought generation failed: ${thoughtResult.data}`);
    }

    const thoughtId = thoughtResult.data._id || thoughtResult.data.id || thoughtResult.data.thoughtId;
    if (!thoughtId) {
      logger.error(`[Orchestrator Pipeline] Thought ID not found in response`, {
        executionId,
        dataKeys: Object.keys(thoughtResult.data || {}),
        data: thoughtResult.data,
      });
      throw new Error('Thought ID not found in thought generation response');
    }

    logger.info(`[Orchestrator Pipeline] Thought generated successfully`, {
      executionId,
      thoughtId,
    });

    await execution.updateOne({
      thoughtId,
      'results.thought': thoughtResult.data,
      'timestamps.thoughtCompleted': new Date(),
      status: 'planning',
    });

    // Store confidence score for thought phase
    await storeConfidenceScore(
      executionId,
      execution.orchestratorId,
      'thought',
      thoughtResult.data,
      orchestratorConfig.agentConfigs.thought
    );

    if (res) {
      sendSSEEvent(res, OrchestratorEventType.THOUGHT, {
        thoughtId,
        thought: thoughtResult.data,
        status: 'completed',
        executionId,
      });
    }

    // Phase 2: Generate Plan
    logger.info(`[Orchestrator Pipeline] Starting plan generation`, {
      executionId,
      thoughtId,
      agentConfigId: orchestratorConfig.agentConfigs.plan,
    });
    await execution.updateOne({
      'timestamps.planStarted': new Date(),
    });

    if (res) {
      sendSSEEvent(res, OrchestratorEventType.PLAN, {
        status: 'generating',
        executionId,
      });
    }

    // Enhance prompt for plan phase
    const planBasePrompt = await getBasePrompt(
      orchestratorConfig.agentConfigs.plan,
      'plan'
    );
    
    const enhancedPlanPrompt = await enhancePrompt(
      planBasePrompt,
      userQuery,
      execution.orchestratorId.toString(),
      'plan',
      {
        includeFewShot: true,
        includeContext: true,
        maxFewShotExamples: 3,
        useMetaPrompting: true,
      }
    ).catch((error) => {
      logger.warn(`[Orchestrator Pipeline] Failed to enhance plan prompt:`, error);
      return planBasePrompt; // Fallback to base prompt
    });

    logger.info(`[Orchestrator Pipeline] Calling generate_plan on agent server`, {
      executionId,
      serverUrl: config.agentMcpServerUrl,
      timeout: orchestratorConfig.timeouts.plan,
    });

    // Estimate input tokens for plan phase
    const planInputText = `${enhancedPlanPrompt}\n${JSON.stringify(thoughtResult.data)}`;
    executionMetrics.phaseMetrics.plan.inputTokens = estimateTokens(planInputText);
    executionMetrics.apiCalls++;
    executionMetrics.phaseMetrics.plan.apiCalls++;

    const planResult = await callMcpTool(
      config.agentMcpServerUrl,
      'generate_plan',
      {
        thoughtId,
        agentConfigId: orchestratorConfig.agentConfigs.plan,
        enableToolSearch: true,
        systemPrompt: enhancedPlanPrompt,
      },
      { timeout: orchestratorConfig.timeouts.plan }
    );

    // Estimate output tokens for plan phase
    if (planResult.success && planResult.data) {
      const planOutputText = JSON.stringify(planResult.data);
      executionMetrics.phaseMetrics.plan.outputTokens = estimateTokens(planOutputText);
    }

    logger.info(`[Orchestrator Pipeline] Plan generation result`, {
      executionId,
      success: planResult.success,
      hasData: !!planResult.data,
      dataType: typeof planResult.data,
      error: planResult.error?.message,
    });

    if (!planResult.success || !planResult.data) {
      logger.error(`[Orchestrator Pipeline] Plan generation failed`, {
        executionId,
        error: planResult.error,
        data: planResult.data,
      });
      throw new Error(
        `Plan generation failed: ${planResult.error?.message || 'Unknown error'}`
      );
    }

    // Handle case where data might be a string (error message)
    if (typeof planResult.data === 'string') {
      logger.error(`[Orchestrator Pipeline] Plan generation returned string instead of object`, {
        executionId,
        data: planResult.data,
      });
      throw new Error(`Plan generation failed: ${planResult.data}`);
    }

    const planId = planResult.data._id || planResult.data.id || planResult.data.planId;
    if (!planId) {
      logger.error(`[Orchestrator Pipeline] Plan ID not found in response`, {
        executionId,
        dataKeys: Object.keys(planResult.data || {}),
        data: planResult.data,
      });
      throw new Error('Plan ID not found in plan generation response');
    }

    logger.info(`[Orchestrator Pipeline] Plan generated successfully`, {
      executionId,
      planId,
    });

    await execution.updateOne({
      planId,
      'results.plan': planResult.data,
      'timestamps.planCompleted': new Date(),
      status: 'executing',
    });

    // Store confidence score for plan phase
    await storeConfidenceScore(
      executionId,
      execution.orchestratorId,
      'plan',
      planResult.data,
      orchestratorConfig.agentConfigs.plan
    );

    if (res) {
      sendSSEEvent(res, OrchestratorEventType.PLAN, {
        planId,
        plan: planResult.data,
        status: 'completed',
        executionId,
      });
    }

    // Phase 3: Execute Task
    logger.info(`[Orchestrator Pipeline] Starting task execution`, {
      executionId,
      planId,
      agentConfigId: orchestratorConfig.agentConfigs.execute,
    });
    await execution.updateOne({
      'timestamps.executionStarted': new Date(),
    });

    if (res) {
      sendSSEEvent(res, OrchestratorEventType.STEP, {
        stepNumber: 0,
        stepName: 'Task Execution Started',
        status: 'started',
        executionId,
        timestamp: new Date().toISOString(),
      });
    }

    // Enhance prompt for execution phase
    const executionBasePrompt = await getBasePrompt(
      orchestratorConfig.agentConfigs.execute,
      'execution'
    );
    
    const enhancedExecutionPrompt = await enhancePrompt(
      executionBasePrompt,
      userQuery,
      execution.orchestratorId.toString(),
      'execution',
      {
        includeFewShot: true,
        includeContext: true,
        maxFewShotExamples: 3,
        useMetaPrompting: true,
      }
    ).catch((error) => {
      logger.warn(`[Orchestrator Pipeline] Failed to enhance execution prompt:`, error);
      return executionBasePrompt; // Fallback to base prompt
    });

    logger.info(`[Orchestrator Pipeline] Calling execute_task on agent server`, {
      executionId,
      serverUrl: config.agentMcpServerUrl,
      timeout: orchestratorConfig.timeouts.execute,
      planId,
      agentConfigId: orchestratorConfig.agentConfigs.execute,
    });

    // Estimate input tokens for execution phase
    const executionInputText = `${enhancedExecutionPrompt}\n${JSON.stringify(planResult.data)}`;
    executionMetrics.phaseMetrics.execution.inputTokens = estimateTokens(executionInputText);
    executionMetrics.apiCalls++;
    executionMetrics.phaseMetrics.execution.apiCalls++;

    const executeResult = await callMcpTool(
      config.agentMcpServerUrl,
      'execute_task',
      {
        planId,
        agentConfigId: orchestratorConfig.agentConfigs.execute,
        systemPrompt: enhancedExecutionPrompt,
      },
      { timeout: orchestratorConfig.timeouts.execute }
    );

    // Estimate output tokens for execution phase (task execution may have multiple steps)
    if (executeResult.success && executeResult.data) {
      const executionOutputText = JSON.stringify(executeResult.data);
      executionMetrics.phaseMetrics.execution.outputTokens = estimateTokens(executionOutputText);
    }

    logger.info(`[Orchestrator Pipeline] Task execution result`, {
      executionId,
      success: executeResult.success,
      hasData: !!executeResult.data,
      dataType: typeof executeResult.data,
      error: executeResult.error?.message,
    });

    if (!executeResult.success || !executeResult.data) {
      logger.error(`[Orchestrator Pipeline] Task execution failed`, {
        executionId,
        error: executeResult.error,
        data: executeResult.data,
        planId,
      });
      throw new Error(
        `Task execution failed: ${executeResult.error?.message || 'Unknown error'}`
      );
    }

    // Handle case where data might be a string (error message)
    if (typeof executeResult.data === 'string') {
      logger.error(`[Orchestrator Pipeline] Task execution returned string instead of object`, {
        executionId,
        data: executeResult.data,
        planId,
      });
      throw new Error(`Task execution failed: ${executeResult.data}`);
    }

    const taskId = executeResult.data._id || executeResult.data.id || executeResult.data.taskId;
    if (!taskId) {
      logger.error(`[Orchestrator Pipeline] Task ID not found in response`, {
        executionId,
        dataKeys: Object.keys(executeResult.data || {}),
        data: executeResult.data,
        planId,
      });
      throw new Error('Task ID not found in task execution response');
    }

    logger.info(`[Orchestrator Pipeline] Task created successfully`, {
      executionId,
      taskId,
      planId,
    });

    await execution.updateOne({
      taskId,
      'results.execution': executeResult.data,
    });

    // Store confidence score for execution phase
    await storeConfidenceScore(
      executionId,
      execution.orchestratorId,
      'execution',
      executeResult.data,
      orchestratorConfig.agentConfigs.execute
    );

    // Phase 4: Monitor Execution
    logger.info(`[Orchestrator Pipeline] Starting to monitor task execution`, {
      executionId,
      taskId,
      pollingInterval: orchestratorConfig.timeouts.polling,
      maxPollingTime: orchestratorConfig.timeouts.execute,
    });

    const monitoringResult = await monitorTaskExecution(
      taskId,
      executionId,
      orchestratorConfig,
      res
    );

    // Note: monitorTaskExecution now continues polling when paused until task completes or fails
    // So monitoringResult.paused should never be true - the function will only return when task is completed/failed
    // If it does return paused: true, it means the task timed out while paused
    if (monitoringResult.paused) {
      logger.error(`[Orchestrator Pipeline] Task execution timed out while paused waiting for user input`, {
        executionId,
        taskId,
        pendingInputsCount: monitoringResult.pendingInputs?.length || 0,
      });
      
      const missingFields = (monitoringResult.pendingInputs || [])
        .map((input: any) => input.field || input.description || '')
        .filter(Boolean)
        .join(', ');

      throw new Error(`Task execution timed out while paused waiting for user input: ${missingFields}`);
    }

    // Phase 5: Generate Summary
    logger.info(`[Orchestrator Pipeline] Starting summary generation`, {
      executionId,
      taskId,
      agentConfigId: orchestratorConfig.agentConfigs.summary,
    });
    
    // Enhance prompt for summary phase
    const summaryBasePrompt = await getBasePrompt(
      orchestratorConfig.agentConfigs.summary,
      'summary'
    );
    
    const enhancedSummaryPrompt = await enhancePrompt(
      summaryBasePrompt,
      userQuery,
      execution.orchestratorId.toString(),
      'summary',
      {
        includeFewShot: true,
        includeContext: true,
        maxFewShotExamples: 3,
        useMetaPrompting: true,
      }
    ).catch((error) => {
      logger.warn(`[Orchestrator Pipeline] Failed to enhance summary prompt:`, error);
      return summaryBasePrompt; // Fallback to base prompt
    });
    
    await execution.updateOne({
      'timestamps.executionCompleted': new Date(),
      'timestamps.summaryStarted': new Date(),
    });

    if (res) {
      sendSSEEvent(res, OrchestratorEventType.SUMMARY, {
        status: 'generating',
        executionId,
      });
    }

    logger.info(`[Orchestrator Pipeline] Calling summarize_task on agent server`, {
      executionId,
      serverUrl: config.agentMcpServerUrl,
      timeout: orchestratorConfig.timeouts.summary,
    });

    // Estimate input tokens for summary phase
    const summaryInputText = `${enhancedSummaryPrompt}\n${JSON.stringify(executeResult.data)}`;
    executionMetrics.phaseMetrics.summary.inputTokens = estimateTokens(summaryInputText);
    executionMetrics.apiCalls++;
    executionMetrics.phaseMetrics.summary.apiCalls++;

    const summaryResult = await callMcpTool(
      config.agentMcpServerUrl,
      'summarize_task',
      {
        taskId,
        format: summaryFormat,
        includeInsights: true,
        includeRecommendations: true,
        systemPrompt: enhancedSummaryPrompt,
      },
      { timeout: orchestratorConfig.timeouts.summary }
    );

    // Estimate output tokens for summary phase
    if (summaryResult.success && summaryResult.data) {
      const summaryOutputText = typeof summaryResult.data === 'string' 
        ? summaryResult.data 
        : JSON.stringify(summaryResult.data);
      executionMetrics.phaseMetrics.summary.outputTokens = estimateTokens(summaryOutputText);
    }

    logger.info(`[Orchestrator Pipeline] Summary generation result`, {
      executionId,
      success: summaryResult.success,
      hasData: !!summaryResult.data,
      error: summaryResult.error?.message,
    });

    let summaryText = '';
    if (summaryResult.success && summaryResult.data) {
      summaryText =
        typeof summaryResult.data === 'string'
          ? summaryResult.data
          : summaryResult.data.summary || JSON.stringify(summaryResult.data);
      logger.info(`[Orchestrator Pipeline] Summary generated`, {
        executionId,
        summaryLength: summaryText.length,
      });
    } else {
      logger.warn(`[Orchestrator Pipeline] Summary generation failed or returned no data`, {
        executionId,
        error: summaryResult.error,
      });
    }

    await execution.updateOne({
      'results.summary': summaryText,
      'timestamps.summaryCompleted': new Date(),
      status: 'completed',
      completedAt: new Date(),
      executionCode: ExecutionCode.ORCHESTRATION_SUCCESS,
      executionMessage: 'Orchestration completed successfully',
    });

    // Store confidence score for summary phase
    if (summaryResult.success && summaryResult.data) {
      await storeConfidenceScore(
        executionId,
        execution.orchestratorId,
        'summary',
        summaryResult.data,
        orchestratorConfig.agentConfigs.summary
      );
    }

    // Store overall confidence score (completed phase)
    const updatedExecution = await OrchestratorExecution.findById(executionId);
    if (updatedExecution) {
      // Collect all confidence scores to calculate overall
      const confidenceScores = await ConfidenceScore.find({ executionId });
      if (confidenceScores.length > 0) {
        // Calculate average overall confidence
        const overallScores = confidenceScores
          .map(cs => {
            if (cs.scores.overall) return cs.scores.overall;
            if (cs.phase === 'thought' && cs.scores.thought) return cs.scores.thought;
            if (cs.phase === 'plan' && cs.scores.plan) return cs.scores.plan;
            if (cs.phase === 'execution' && cs.scores.execution) return cs.scores.execution;
            if (cs.phase === 'summary' && cs.scores.summary) return cs.scores.summary;
            return 0;
          })
          .filter(score => score > 0);
        
        if (overallScores.length > 0) {
          const averageOverall = overallScores.reduce((a, b) => a + b, 0) / overallScores.length;
          await ConfidenceScore.create({
            executionId,
            orchestratorId: execution.orchestratorId,
            scores: { overall: averageOverall },
            phase: 'completed',
            reportedAt: new Date(),
          });
        }
      }
    }

    // Calculate total token usage
    executionMetrics.tokenUsage.input = 
      executionMetrics.phaseMetrics.thought.inputTokens +
      executionMetrics.phaseMetrics.plan.inputTokens +
      executionMetrics.phaseMetrics.execution.inputTokens +
      executionMetrics.phaseMetrics.summary.inputTokens;
    
    executionMetrics.tokenUsage.output = 
      executionMetrics.phaseMetrics.thought.outputTokens +
      executionMetrics.phaseMetrics.plan.outputTokens +
      executionMetrics.phaseMetrics.execution.outputTokens +
      executionMetrics.phaseMetrics.summary.outputTokens;
    
    executionMetrics.tokenUsage.total = 
      executionMetrics.tokenUsage.input + executionMetrics.tokenUsage.output;

    // Store metrics in execution for later collection
    try {
      await execution.updateOne({
        $set: {
          'metrics.apiCalls': executionMetrics.apiCalls,
          'metrics.tokenUsage': executionMetrics.tokenUsage,
          'metrics.phaseMetrics': executionMetrics.phaseMetrics,
        },
      });
      logger.info(`[Orchestrator Pipeline] Stored execution metrics`, {
        executionId,
        apiCalls: executionMetrics.apiCalls,
        totalTokens: executionMetrics.tokenUsage.total,
      });
    } catch (error: any) {
      logger.error(`[Orchestrator Pipeline] Failed to store execution metrics:`, {
        executionId,
        error: error.message,
        stack: error.stack,
        errorName: error.name,
      });
      // Continue - metrics storage failure shouldn't block execution
    }

    // Collect performance metrics
    await collectMetrics(executionId).catch((error: any) => {
      logger.error(`[Orchestrator Pipeline] Failed to collect metrics:`, {
        executionId,
        error: error.message,
        stack: error.stack,
        errorName: error.name,
      });
      // Don't throw - metrics collection is non-critical
    });

    // Call performance tools to capture detailed metrics (Phase 3)
    try {
      const metrics = await PerformanceMetrics.findOne({ executionId });
      if (metrics) {
        await performanceTools.capture_performance_metrics.handler({
          executionId,
          metrics: {
            execution: {
              status: metrics.execution.status,
              latency: metrics.execution.latency,
            },
            resources: metrics.resources,
            quality: metrics.quality,
            confidence: metrics.confidence,
          },
        });
        logger.info(`[Orchestrator Pipeline] Captured performance metrics via tools`, {
          executionId,
          status: metrics.execution.status,
        });
      } else {
        logger.warn(`[Orchestrator Pipeline] No PerformanceMetrics found for execution`, {
          executionId,
        });
      }
    } catch (error: any) {
      logger.error(`[Orchestrator Pipeline] Failed to capture performance metrics via tools:`, {
        executionId,
        error: error.message,
        stack: error.stack,
        errorName: error.name,
      });
      // Don't throw - performance tool integration is non-critical
    }

    // Generate embeddings asynchronously (don't block)
    generateExecutionEmbeddings(executionId).catch((error: any) => {
      logger.error(`[Orchestrator Pipeline] Failed to generate embeddings:`, {
        executionId,
        error: error.message,
        stack: error.stack,
        errorName: error.name,
      });
      // Don't throw - embedding generation is non-critical
    });

    // Create memory for successful execution (Phase 3)
    try {
      const finalExecution = await OrchestratorExecution.findById(executionId);
      if (finalExecution && finalExecution.status === 'completed') {
        // Get metrics to determine if this is a high-quality execution
        const metrics = await PerformanceMetrics.findOne({ executionId });
        const quality = metrics?.quality?.outputCompleteness || 0;
        const confidence = metrics?.confidence?.overall || 0;

        // Only create memory for high-quality successful executions
        if (quality >= 70 && confidence >= 70) {
          const memoryTitle = `Successful execution: ${userQuery.substring(0, 50)}${userQuery.length > 50 ? '...' : ''}`;
          const memoryDescription = `Successfully completed execution with quality score ${quality.toFixed(1)}% and confidence ${confidence.toFixed(1)}%`;
          
          await createMemory(
            executionId,
            execution.orchestratorId.toString(),
            'success',
            memoryTitle,
            memoryDescription,
            userQuery,
            {
              thought: finalExecution.results?.thought,
              plan: finalExecution.results?.plan,
              execution: finalExecution.results?.execution,
              summary: finalExecution.results?.summary,
            },
            finalExecution.results?.summary,
            ['success', 'completed', finalExecution.classification?.category || 'general']
          );
          
          logger.info(`[Orchestrator Pipeline] Created memory for successful execution`, {
            executionId,
            quality,
            confidence,
          });
        } else {
          logger.debug(`[Orchestrator Pipeline] Skipping memory creation - quality or confidence too low`, {
            executionId,
            quality,
            confidence,
          });
        }
      }
    } catch (error: any) {
      logger.error(`[Orchestrator Pipeline] Failed to create memory:`, {
        executionId,
        error: error.message,
        stack: error.stack,
        errorName: error.name,
      });
      // Don't throw - memory creation is non-critical
    }

    if (res) {
      sendSSEEvent(res, OrchestratorEventType.SUMMARY, {
        summary: summaryText,
        status: 'completed',
        executionId,
      });

      sendSSEComplete(res, executionId, ExecutionCode.ORCHESTRATION_SUCCESS, 'Orchestration completed successfully', {
        thought: execution.results.thought,
        plan: execution.results.plan,
        execution: execution.results.execution,
        summary: summaryText,
      });
    }

    return {
      success: true,
      executionCode: ExecutionCode.ORCHESTRATION_SUCCESS,
      executionMessage: 'Orchestration completed successfully',
      results: {
        thought: execution.results.thought,
        plan: execution.results.plan,
        execution: execution.results.execution,
        summary: summaryText,
      },
    };
  } catch (error: any) {
    logger.error(`[Orchestrator Pipeline] Error`, {
      executionId,
      error: error.message,
    });

    await execution.updateOne({
      status: 'failed',
      completedAt: new Date(),
      'results.error': {
        message: error.message,
        stack: error.stack,
      },
      executionCode: ExecutionCode.ORCHESTRATION_FAILED,
      executionMessage: error.message || 'Orchestration failed',
    });

    // Store partial metrics even for failed executions
    if (executionMetrics.apiCalls > 0) {
      try {
        await execution.updateOne({
          $set: {
            'metrics.apiCalls': executionMetrics.apiCalls,
            'metrics.tokenUsage': executionMetrics.tokenUsage,
            'metrics.phaseMetrics': executionMetrics.phaseMetrics,
          },
        });
        logger.info(`[Orchestrator Pipeline] Stored partial execution metrics for failed execution`, {
          executionId,
          apiCalls: executionMetrics.apiCalls,
        });
      } catch (error: any) {
        logger.error(`[Orchestrator Pipeline] Failed to store partial execution metrics:`, error);
      }
    }

    // Collect performance metrics even for failed executions
    await collectMetrics(executionId).catch((error) => {
      logger.warn(`[Orchestrator Pipeline] Failed to collect metrics:`, error);
      // Don't throw - metrics collection is non-critical
    });

    if (res) {
      sendSSEError(res, error, executionId);
    }

    return {
      success: false,
      executionCode: ExecutionCode.ORCHESTRATION_FAILED,
      executionMessage: error.message || 'Orchestration failed',
      error: {
        message: error.message,
        stack: error.stack,
      },
    };
  }
}

/**
 * Monitor task execution by polling get_task - simplified, just streams progress
 */
async function monitorTaskExecution(
  taskId: string,
  executionId: string,
  orchestratorConfig: OrchestratorConfig,
  res?: any
): Promise<{
  paused: boolean;
  pendingInputs?: Array<{ stepId: string; field: string; description?: string }>;
  task?: any;
}> {
  const maxPollingTime = orchestratorConfig.timeouts.execute || 300000; // 5 minutes default
  const pollingInterval = orchestratorConfig.timeouts.polling || 2000; // 2 seconds default
  const startTime = Date.now();

  let pollCount = 0;
  while (Date.now() - startTime < maxPollingTime) {
    pollCount++;
    logger.debug(`[Orchestrator Pipeline] Polling task status (attempt ${pollCount})`, {
      executionId,
      taskId,
      elapsed: Date.now() - startTime,
    });

    const taskResult = await callMcpTool(
      config.agentMcpServerUrl,
      'get_task',
      { id: taskId },
      { timeout: 10000 }
    );

    if (!taskResult.success || !taskResult.data) {
      logger.error(`[Orchestrator Pipeline] Failed to get task status`, {
        executionId,
        taskId,
        error: taskResult.error,
      });
      throw new Error(
        `Failed to get task status: ${taskResult.error?.message || 'Unknown error'}`
      );
    }

    const task = taskResult.data;
    const status = task.status || task.task?.status || task.data?.status;

    logger.debug(`[Orchestrator Pipeline] Task status retrieved`, {
      executionId,
      taskId,
      status,
      hasPendingInputs: !!(task.pendingInputs || task.pendingUserInputs || task.task?.pendingInputs || task.task?.pendingUserInputs),
      currentStep: task.currentStep || task.currentStepIndex,
      stepCount: task.stepOutputs ? (typeof task.stepOutputs === 'object' ? Object.keys(task.stepOutputs).length : task.stepOutputs.length) : 0,
    });

    // Update execution with current step
    const currentStep = task.currentStep || task.currentStepIndex;
    const stepOutputs = task.stepOutputs || task.task?.stepOutputs;
    const stepCount = stepOutputs ? (typeof stepOutputs === 'object' ? Object.keys(stepOutputs).length : stepOutputs.length) : 0;
    
    if (currentStep !== undefined || stepCount > 0) {
      await OrchestratorExecution.findByIdAndUpdate(executionId, {
        currentStep: currentStep !== undefined ? currentStep : stepCount,
      });

      if (res && stepOutputs && stepCount > 0) {
        // Stream step progress - handle both array and object formats
        let lastStep: any;
        if (Array.isArray(stepOutputs)) {
          lastStep = stepOutputs[stepOutputs.length - 1];
        } else if (typeof stepOutputs === 'object') {
          const stepKeys = Object.keys(stepOutputs);
          if (stepKeys.length > 0) {
            lastStep = stepOutputs[stepKeys[stepKeys.length - 1]];
          }
        }
        
        if (lastStep) {
          sendSSEEvent(res, OrchestratorEventType.STEP, {
            stepNumber: currentStep !== undefined ? currentStep : stepCount,
            stepName: lastStep.stepName || lastStep.name || `Step ${currentStep !== undefined ? currentStep : stepCount}`,
            status: lastStep.status || 'in_progress',
            output: lastStep.output || lastStep.result,
            executionId,
            timestamp: new Date().toISOString(),
          });
        }
      }

    }

    // Check if task is paused (waiting for user input) - only if status is explicitly 'paused'
    const pendingInputs = task.pendingInputs || task.pendingUserInputs || task.task?.pendingInputs || task.task?.pendingUserInputs || [];
    if (status === 'paused' && pendingInputs.length > 0) {
      logger.info(`[Orchestrator Pipeline] Task is paused, waiting for user input`, {
        executionId,
        taskId,
        pendingInputsCount: pendingInputs.length,
      });

      // Send USER_INPUT_REQUIRED event so test runner can handle it (only once per pause)
      // Track if we've already sent the event for this pause to avoid spamming
      const pauseKey = `${taskId}_${pendingInputs.length}`;
      if (res && !(res._userInputEventSent && res._userInputEventSent[pauseKey])) {
        const formattedPendingInputs = Array.isArray(pendingInputs) ? pendingInputs.map((input: any) => ({
          stepId: input.stepId || input.step_id || '',
          field: input.field || '',
          description: input.description || input.message || '',
        })) : [];
        
        sendSSEEvent(res, OrchestratorEventType.USER_INPUT_REQUIRED, {
          taskId,
          executionId,
          pendingInputs: formattedPendingInputs,
          timestamp: new Date().toISOString(),
        });
        
        // Mark that we've sent the event for this pause
        if (!res._userInputEventSent) {
          res._userInputEventSent = {};
        }
        res._userInputEventSent[pauseKey] = true;
      }

      // Continue polling - don't return early, wait for user inputs to be provided
      // The task will resume once inputs are provided, and we'll detect it on the next poll
      logger.debug(`[Orchestrator Pipeline] Task paused, continuing to poll for resume`, {
        executionId,
        taskId,
        pendingInputsCount: pendingInputs.length,
      });
      
      // Wait a bit longer when paused to give time for user inputs to be provided
      await new Promise((resolve) => setTimeout(resolve, pollingInterval * 2));
      continue; // Continue polling loop - don't return, wait for task to resume
    }

    // Check if task is completed
    if (status === 'completed' || status === 'done') {
      logger.info(`[Orchestrator Pipeline] Task execution completed`, {
        executionId,
        taskId,
        totalPolls: pollCount,
        elapsed: Date.now() - startTime,
      });

      await OrchestratorExecution.findByIdAndUpdate(executionId, {
        'results.execution': task,
      });
      return { paused: false, task };
    }

    // Check if task failed
    if (status === 'failed' || status === 'error') {
      logger.error(`[Orchestrator Pipeline] Task execution failed`, {
        executionId,
        taskId,
        error: task.error,
      });
      throw new Error(`Task execution failed: ${task.error || 'Unknown error'}`);
    }

    // If status is 'in_progress' or similar, continue polling
    logger.debug(`[Orchestrator Pipeline] Task still in progress`, {
      executionId,
      taskId,
      status,
      currentStep,
      stepCount,
    });

    // Wait before next poll
    await new Promise((resolve) => setTimeout(resolve, pollingInterval));
  }

  // Timeout
  throw new Error(`Task execution timed out after ${maxPollingTime}ms`);
}


