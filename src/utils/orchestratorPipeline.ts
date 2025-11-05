import { callMcpTool } from './mcpClient.js';
import { config } from '../config.js';
import { OrchestratorExecution } from '../models/index.js';
import { logger } from './logger.js';
import {
  OrchestratorEventType,
  sendSSEEvent,
  sendSSEError,
  sendSSEComplete,
} from './orchestratorStreamer.js';

/**
 * Execution status codes
 */
export enum ExecutionCode {
  ORCHESTRATION_SUCCESS = 'ORCHESTRATION_SUCCESS',
  ORCHESTRATION_FAILED = 'ORCHESTRATION_FAILED',
  ORCHESTRATION_TIMEOUT = 'ORCHESTRATION_TIMEOUT',
  ORCHESTRATION_PAUSED = 'ORCHESTRATION_PAUSED',
  ORCHESTRATION_CANCELLED = 'ORCHESTRATION_CANCELLED',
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
 * Run the orchestrator pipeline - simplified, just streams results
 */
export async function runOrchestratorPipeline(
  executionId: string,
  orchestratorConfig: OrchestratorConfig,
  userQuery: string,
  conversationHistory: Array<{ role: string; content: string }>,
  res?: any // Optional SSE response stream for direct streaming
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

  try {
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

    logger.info(`[Orchestrator Pipeline] Calling generate_thoughts on agent server`, {
      executionId,
      serverUrl: config.agentMcpServerUrl,
      timeout: orchestratorConfig.timeouts.thought,
    });

    const thoughtResult = await callMcpTool(
      config.agentMcpServerUrl,
      'generate_thoughts',
      {
        userQuery,
        agentConfigId: orchestratorConfig.agentConfigs.thought,
        conversationHistory,
        enableToolSearch: true,
      },
      { timeout: orchestratorConfig.timeouts.thought }
    );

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

    logger.info(`[Orchestrator Pipeline] Calling generate_plan on agent server`, {
      executionId,
      serverUrl: config.agentMcpServerUrl,
      timeout: orchestratorConfig.timeouts.plan,
    });

    const planResult = await callMcpTool(
      config.agentMcpServerUrl,
      'generate_plan',
      {
        thoughtId,
        agentConfigId: orchestratorConfig.agentConfigs.plan,
        enableToolSearch: true,
      },
      { timeout: orchestratorConfig.timeouts.plan }
    );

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

    logger.info(`[Orchestrator Pipeline] Calling execute_task on agent server`, {
      executionId,
      serverUrl: config.agentMcpServerUrl,
      timeout: orchestratorConfig.timeouts.execute,
      planId,
      agentConfigId: orchestratorConfig.agentConfigs.execute,
    });

    const executeResult = await callMcpTool(
      config.agentMcpServerUrl,
      'execute_task',
      {
        planId,
        agentConfigId: orchestratorConfig.agentConfigs.execute,
      },
      { timeout: orchestratorConfig.timeouts.execute }
    );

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

    if (monitoringResult.paused) {
      // Instead of pausing, stream a message asking for the missing info
      const missingFields = (monitoringResult.pendingInputs || [])
        .map((input: any) => input.field || input.description || '')
        .filter(Boolean)
        .join(', ');

      const message = `I need the following information to continue: ${missingFields}. Please provide these details and I'll complete the task.`;

      if (res) {
        sendSSEEvent(res, OrchestratorEventType.STEP, {
          stepNumber: 0,
          stepName: 'User Input Required',
          status: 'waiting',
          output: message,
          executionId,
          timestamp: new Date().toISOString(),
          pendingInputs: monitoringResult.pendingInputs || [],
        });
      }

      // Record as completed but note that user input was needed
      await execution.updateOne({
        status: 'completed',
        'results.execution': {
          ...monitoringResult.task,
          requiresUserInput: true,
          pendingInputs: monitoringResult.pendingInputs || [],
        },
      });

      return {
        success: true,
        executionCode: ExecutionCode.ORCHESTRATION_SUCCESS,
        executionMessage: message,
        results: {
          ...monitoringResult,
          message,
        },
      };
    }

    // Phase 5: Generate Summary
    logger.info(`[Orchestrator Pipeline] Starting summary generation`, {
      executionId,
      taskId,
      agentConfigId: orchestratorConfig.agentConfigs.summary,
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

    const summaryResult = await callMcpTool(
      config.agentMcpServerUrl,
      'summarize_task',
      {
        taskId,
        format: 'detailed',
        includeInsights: true,
        includeRecommendations: true,
      },
      { timeout: orchestratorConfig.timeouts.summary }
    );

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

      return {
        paused: true,
        pendingInputs: Array.isArray(pendingInputs) ? pendingInputs.map((input: any) => ({
          stepId: input.stepId || input.step_id || '',
          field: input.field || '',
          description: input.description || input.message || '',
        })) : [],
        task,
      };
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


