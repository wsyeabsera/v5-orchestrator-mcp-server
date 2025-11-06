import { OrchestratorExecution, PerformanceMetrics, ConfidenceScore, TestPrompt, TestRun } from '../models/index.js';
import { orchestratorTools } from '../tools/orchestratorTools.js';
import { collectMetrics } from './metricsCollector.js';
import { logger } from './logger.js';
import { Types } from 'mongoose';
import { callMcpTool } from './mcpClient.js';
import { config } from '../config.js';
import { ExecutionCode, runOrchestratorPipeline, OrchestratorConfig } from './orchestratorPipeline.js';
import { OrchestratorEventType, sendSSEEvent, sendSSEError, sendSSEComplete } from './orchestratorStreamer.js';
import { Orchestrator } from '../models/index.js';

export interface ExecutionConfig {
  parallel: boolean;
  maxConcurrent: number;
  timeout: number; // Per-test timeout in ms
  continueOnError: boolean;
}

export interface ExecutionProgress {
  total: number;
  completed: number;
  passed: number;
  failed: number;
  error: number;
  timeout: number;
  current?: string; // Current test being executed
}

export interface TestExecutionResult {
  testCaseId?: string;
  promptId: string;
  executionId?: string;
  status: 'passed' | 'failed' | 'error' | 'timeout';
  metrics: {
    latency: number;
    phaseLatencies?: {
      thought?: number;
      plan?: number;
      execution?: number;
      summary?: number;
    };
    tokenUsage?: number;
    cost?: number;
  };
  actualOutcome: {
    success: boolean;
    executionCode: string;
    executionMessage?: string;
  };
  confidence?: number;
  userInputsProvided?: number; // Count of user input interactions
  userInputsRequired?: number; // Count of times user input was needed
  userInputsConfigured?: number; // Count of user inputs configured in test prompt
  error?: {
    message: string;
    phase?: string;
  };
  startedAt: Date;
  completedAt: Date;
}

/**
 * Determine if execution is truly complete (not just marked complete with pending inputs)
 */
function isExecutionTrulyComplete(execution: any): boolean {
  // If status is 'failed', it's truly complete
  if (execution.status === 'failed') {
    return true;
  }
  
  // If status is 'completed', check if it requires user input
  if (execution.status === 'completed') {
    const execResults = execution.results?.execution || execution.results;
    const requiresInput = execResults?.requiresUserInput === true;
    const hasPendingInputs = Array.isArray(execResults?.pendingInputs) && 
                             execResults.pendingInputs.length > 0;
    
    // Also check top-level pendingInputs field
    const hasTopLevelPendingInputs = Array.isArray(execution.pendingInputs) && 
                                     execution.pendingInputs.length > 0;
    
    // Not truly complete if it requires user input or has pending inputs
    return !requiresInput && !hasPendingInputs && !hasTopLevelPendingInputs;
  }
  
  // Other statuses are not complete
  return false;
}

/**
 * Get real-time task status via MCP
 */
async function getTaskStatus(taskId: string): Promise<{
  status?: string;
  pendingInputs?: Array<{ stepId: string; field: string; description?: string }>;
  userInputs?: Record<string, any>;
  isPaused: boolean;
  error?: string;
}> {
  if (!taskId) {
    return { isPaused: false };
  }
  
  try {
    const taskResult = await callMcpTool(
      config.agentMcpServerUrl,
      'get_task',
      { id: taskId },
      { timeout: 10000 }
    );
    
    if (taskResult.success && taskResult.data) {
      const task = taskResult.data.task || taskResult.data;
      const status = task.status || task.task?.status || task.data?.status;
      const pendingInputs = task.pendingUserInputs || task.pendingInputs || task.task?.pendingUserInputs || task.task?.pendingInputs || [];
      
      return {
        status,
        pendingInputs: Array.isArray(pendingInputs) ? pendingInputs.map((input: any) => ({
          stepId: input.stepId || input.step_id || '',
          field: input.field || '',
          description: input.description || input.message || '',
        })) : [],
        userInputs: task.userInputs || task.task?.userInputs,
        isPaused: status === 'paused',
      };
    }
    
    return { isPaused: false, error: 'Task not found or invalid response' };
  } catch (error: any) {
    logger.debug(`[TestRunner] Error getting task status: ${error.message}`);
    return { isPaused: false, error: error.message };
  }
}

/**
 * Check if execution requires user input
 * Always checks actual task status for real-time information
 */
async function checkForUserInputRequired(executionId: string): Promise<{
  requiresInput: boolean;
  pendingInputs?: Array<{ stepId: string; field: string; description?: string }>;
  taskId?: string;
  taskStatus?: string;
}> {
  const execution = await OrchestratorExecution.findById(executionId);
  
  if (!execution) {
    return { requiresInput: false };
  }
  
  // CRITICAL: Always check actual task status for real-time information
  // Don't rely on stale execution data
  if (execution.taskId) {
    const taskStatus = await getTaskStatus(execution.taskId);
    
    // Only return requiresInput: true if task is actually paused
    if (taskStatus.isPaused && taskStatus.pendingInputs && taskStatus.pendingInputs.length > 0) {
      return {
        requiresInput: true,
        pendingInputs: taskStatus.pendingInputs,
        taskId: execution.taskId,
        taskStatus: taskStatus.status,
      };
    }
    
    // Return task status even if not paused (for monitoring)
    return {
      requiresInput: false,
      taskId: execution.taskId,
      taskStatus: taskStatus.status,
    };
  }
  
  // Fallback: Check execution results if no taskId (shouldn't happen in normal flow)
  const executionResults = execution.results?.execution || execution.results;
  if (executionResults?.requiresUserInput && executionResults?.pendingInputs) {
    logger.warn(`[TestRunner] Execution indicates user input required but no taskId available`, {
      executionId,
    });
    return {
      requiresInput: true,
      pendingInputs: Array.isArray(executionResults.pendingInputs)
        ? executionResults.pendingInputs.map((input: any) => ({
            stepId: input.stepId || input.step_id || '',
            field: input.field || '',
            description: input.description || input.message || '',
          }))
        : [],
      taskId: execution.taskId,
    };
  }
  
  return { requiresInput: false };
}

/**
 * Provide user inputs to resume a paused task
 * Verifies task status before and after providing inputs
 */
async function provideUserInputs(
  taskId: string,
  userInputs: Array<{ stepId: string; field: string; value: any }>
): Promise<{ success: boolean; taskStatus?: string; error?: string }> {
  logger.info(`[TestRunner] Preparing to provide user inputs to task ${taskId}`, {
    taskId,
    inputCount: userInputs.length,
  });
  
  // Step 1: Verify task status before providing inputs
  const taskStatusBefore = await getTaskStatus(taskId);
  
  if (!taskStatusBefore.isPaused) {
    const errorMsg = `Task ${taskId} is not paused. Current status: ${taskStatusBefore.status || 'unknown'}`;
    logger.warn(`[TestRunner] ${errorMsg}`, {
      taskId,
      taskStatus: taskStatusBefore.status,
      pendingInputs: taskStatusBefore.pendingInputs?.length || 0,
    });
    return {
      success: false,
      taskStatus: taskStatusBefore.status,
      error: errorMsg,
    };
  }
  
  logger.info(`[TestRunner] Task ${taskId} is paused, providing user inputs`, {
    taskId,
    taskStatus: taskStatusBefore.status,
    pendingInputsCount: taskStatusBefore.pendingInputs?.length || 0,
    providedInputsCount: userInputs.length,
  });
  
  // Step 2: Call resume_task
  const result = await callMcpTool(
    config.agentMcpServerUrl,
    'resume_task',
    {
      taskId,
      userInputs: userInputs.map(input => ({
        stepId: input.stepId,
        field: input.field,
        value: input.value !== undefined ? input.value : null,
      })),
    },
    { timeout: 30000 }
  );
  
  if (!result.success) {
    const errorMsg = `Failed to provide user inputs: ${result.error?.message || 'Unknown error'}`;
    logger.error(`[TestRunner] ${errorMsg}`, {
      taskId,
      error: result.error,
    });
    return {
      success: false,
      taskStatus: taskStatusBefore.status,
      error: errorMsg,
    };
  }
  
  // Step 3: Wait a bit for task to process the resume
  await new Promise(resolve => setTimeout(resolve, 3000));
  
  // Step 4: Verify task resumed successfully
  const taskStatusAfter = await getTaskStatus(taskId);
  
  if (taskStatusAfter.status === 'in_progress' || taskStatusAfter.status === 'completed') {
    logger.info(`[TestRunner] Successfully provided user inputs and task resumed`, {
      taskId,
      statusBefore: taskStatusBefore.status,
      statusAfter: taskStatusAfter.status,
      inputsProvided: userInputs.length,
    });
    return {
      success: true,
      taskStatus: taskStatusAfter.status,
    };
  } else if (taskStatusAfter.isPaused) {
    const errorMsg = `Task ${taskId} is still paused after providing inputs. May need more inputs or task failed to resume.`;
    logger.warn(`[TestRunner] ${errorMsg}`, {
      taskId,
      statusAfter: taskStatusAfter.status,
      remainingPendingInputs: taskStatusAfter.pendingInputs?.length || 0,
    });
    return {
      success: false,
      taskStatus: taskStatusAfter.status,
      error: errorMsg,
    };
  } else {
    logger.warn(`[TestRunner] Task ${taskId} status changed unexpectedly after providing inputs`, {
      taskId,
      statusBefore: taskStatusBefore.status,
      statusAfter: taskStatusAfter.status,
    });
    return {
      success: taskStatusAfter.status === 'completed',
      taskStatus: taskStatusAfter.status,
    };
  }
}

/**
 * Normalize field names for better matching
 * Converts various formats to a common format for comparison
 */
function normalizeFieldName(fieldName: string): string[] {
  if (!fieldName) return [];
  
  const normalized = fieldName.toLowerCase().trim();
  const variations: string[] = [normalized];
  
  // Add variations: snake_case, camelCase, kebab-case
  if (normalized.includes('_')) {
    // snake_case -> camelCase
    const camelCase = normalized.replace(/_([a-z])/g, (_, letter) => letter.toUpperCase());
    variations.push(camelCase);
    // snake_case -> kebab-case
    variations.push(normalized.replace(/_/g, '-'));
  } else if (normalized.includes('-')) {
    // kebab-case -> camelCase
    const camelCase = normalized.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
    variations.push(camelCase);
    // kebab-case -> snake_case
    variations.push(normalized.replace(/-/g, '_'));
  } else if (/[a-z][A-Z]/.test(normalized)) {
    // camelCase -> snake_case
    const snakeCase = normalized.replace(/([a-z])([A-Z])/g, '$1_$2').toLowerCase();
    variations.push(snakeCase);
    // camelCase -> kebab-case
    variations.push(normalized.replace(/([a-z])([A-Z])/g, '$1-$2').toLowerCase());
  }
  
  // Also add original (case-insensitive)
  variations.push(normalized);
  
  // Remove duplicates
  return [...new Set(variations)];
}

/**
 * Check if two field names match (with normalization)
 */
function fieldsMatch(field1: string, field2: string): boolean {
  if (!field1 || !field2) return false;
  
  // Exact match (case-insensitive)
  if (field1.toLowerCase() === field2.toLowerCase()) {
    return true;
  }
  
  // Normalized match
  const norm1 = normalizeFieldName(field1);
  const norm2 = normalizeFieldName(field2);
  
  return norm1.some(n1 => norm2.includes(n1));
}

/**
 * Check if stepIds match (flexible matching)
 */
function stepIdsMatch(stepId1?: string, stepId2?: string): boolean {
  if (!stepId1 && !stepId2) return true; // Both empty, consider match
  if (!stepId1 || !stepId2) return false; // One empty, one not, no match
  
  // Exact match (case-insensitive)
  if (stepId1.toLowerCase() === stepId2.toLowerCase()) {
    return true;
  }
  
  // Check if one contains the other (for cases like "step1" vs "create_inspection_step1")
  const s1 = stepId1.toLowerCase();
  const s2 = stepId2.toLowerCase();
  
  return s1.includes(s2) || s2.includes(s1);
}

/**
 * Resolve user inputs from pending inputs and test prompt configuration
 * Enhanced with fuzzy matching, field normalization, and better stepId handling
 */
function resolveUserInputs(
  pendingInputs: Array<{ stepId: string; field: string; description?: string }>,
  testPromptUserInputs?: Array<{
    stepId?: string;
    field: string;
    value: any;
    description?: string;
    order?: number;
  }>
): Array<{ stepId: string; field: string; value: any }> {
  if (!testPromptUserInputs || testPromptUserInputs.length === 0) {
    return [];
  }
  
  const resolved: Array<{ stepId: string; field: string; value: any }> = [];
  const usedInputs = new Set<number>();
  
  // Sort test prompt inputs by order if available
  const sortedInputs = [...testPromptUserInputs].sort((a, b) => {
    const orderA = a.order || 0;
    const orderB = b.order || 0;
    return orderA - orderB;
  });
  
  // Match each pending input with a test prompt input
  for (const pendingInput of pendingInputs) {
    let matched = false;
    let bestMatch: { index: number; score: number } | null = null;
    
    // Strategy 1: Try exact match first (stepId + field)
    if (pendingInput.stepId) {
      for (let i = 0; i < sortedInputs.length; i++) {
        if (usedInputs.has(i)) continue;
        
        const testInput = sortedInputs[i];
        if (
          stepIdsMatch(testInput.stepId, pendingInput.stepId) &&
          fieldsMatch(testInput.field, pendingInput.field)
        ) {
          resolved.push({
            stepId: pendingInput.stepId,
            field: pendingInput.field,
            value: testInput.value,
          });
          usedInputs.add(i);
          matched = true;
          break;
        }
      }
    }
    
    // Strategy 2: Try field-only match with fuzzy matching
    if (!matched) {
      for (let i = 0; i < sortedInputs.length; i++) {
        if (usedInputs.has(i)) continue;
        
        const testInput = sortedInputs[i];
        if (fieldsMatch(testInput.field, pendingInput.field)) {
          // Score the match (exact stepId match = higher score)
          const stepIdScore = stepIdsMatch(testInput.stepId, pendingInput.stepId) ? 2 : 0;
          const fieldScore = testInput.field.toLowerCase() === pendingInput.field.toLowerCase() ? 2 : 1;
          const totalScore = stepIdScore + fieldScore;
          
          if (!bestMatch || totalScore > bestMatch.score) {
            bestMatch = { index: i, score: totalScore };
          }
        }
      }
      
      if (bestMatch) {
        const testInput = sortedInputs[bestMatch.index];
        resolved.push({
          stepId: pendingInput.stepId,
          field: pendingInput.field,
          value: testInput.value,
        });
        usedInputs.add(bestMatch.index);
        matched = true;
      }
    }
    
    // Strategy 3: Try partial field name match (contains)
    if (!matched) {
      const pendingFieldLower = pendingInput.field.toLowerCase();
      for (let i = 0; i < sortedInputs.length; i++) {
        if (usedInputs.has(i)) continue;
        
        const testInput = sortedInputs[i];
        const testFieldLower = testInput.field.toLowerCase();
        
        // Check if one field name contains the other (for partial matches)
        if (pendingFieldLower.includes(testFieldLower) || testFieldLower.includes(pendingFieldLower)) {
          resolved.push({
            stepId: pendingInput.stepId,
            field: pendingInput.field,
            value: testInput.value,
          });
          usedInputs.add(i);
          matched = true;
          break;
        }
      }
    }
    
    // Strategy 4: Fallback - use first available input by order (only if no better match)
    // This is a last resort and should be logged as a warning
    if (!matched && sortedInputs.length > 0) {
      for (let i = 0; i < sortedInputs.length; i++) {
        if (usedInputs.has(i)) continue;
        
        const testInput = sortedInputs[i];
        logger.warn(`[TestRunner] Using fallback input matching for field "${pendingInput.field}" (stepId: ${pendingInput.stepId}) with test input "${testInput.field}"`, {
          pendingField: pendingInput.field,
          pendingStepId: pendingInput.stepId,
          testField: testInput.field,
          testStepId: testInput.stepId,
        });
        
        resolved.push({
          stepId: pendingInput.stepId,
          field: pendingInput.field,
          value: testInput.value,
        });
        usedInputs.add(i);
        break;
      }
    }
    
    // Log if no match found at all
    if (!matched) {
      logger.warn(`[TestRunner] No matching input found for field "${pendingInput.field}" (stepId: ${pendingInput.stepId})`, {
        pendingField: pendingInput.field,
        pendingStepId: pendingInput.stepId,
        availableFields: sortedInputs.map(i => i.field),
        availableStepIds: sortedInputs.map(i => i.stepId).filter(Boolean),
      });
    }
  }
  
  return resolved;
}

/**
 * Wait for execution to complete
 */
async function waitForExecution(executionId: string, timeout: number): Promise<any> {
  const startTime = Date.now();
  const pollInterval = 2000; // Poll every 2 seconds
  
  while (Date.now() - startTime < timeout) {
    const execution = await OrchestratorExecution.findById(executionId);
    
    if (!execution) {
      return null;
    }
    
    if (execution.status === 'completed' || execution.status === 'failed') {
      return execution;
    }
    
    // Wait before next poll
    await new Promise(resolve => setTimeout(resolve, pollInterval));
  }
  
  return null; // Timeout
}

/**
 * Update TestPrompt statistics
 */
async function updatePromptStats(
  promptId: string,
  result: TestExecutionResult
): Promise<void> {
  const prompt = await TestPrompt.findOne({ promptId });
  if (!prompt) return;
  
  const stats = prompt.stats || {
    executionCount: 0,
    successCount: 0,
    failureCount: 0,
    averageLatency: 0,
  };
  
  stats.executionCount++;
  if (result.status === 'passed') {
    stats.successCount++;
  } else {
    stats.failureCount++;
  }
  
  // Recalculate average latency
  const totalLatency = stats.averageLatency * (stats.executionCount - 1) +
                       result.metrics.latency;
  stats.averageLatency = totalLatency / stats.executionCount;
  stats.lastExecutedAt = result.completedAt;
  stats.lastExecutionId = result.executionId;
  
  await prompt.updateOne({ stats });
}

/**
 * Execute a single test prompt with streaming support
 * This version streams events in real-time and handles user inputs automatically
 */
export async function executeTestPromptStreaming(
  promptId: string,
  orchestratorId: string,
  timeout: number,
  expectedOutcome: any,
  userInputs: Array<{
    stepId?: string;
    field: string;
    value: any;
    description?: string;
    order?: number;
  }> | undefined,
  res: any, // SSE response stream
  runId: string // TestRun ID for tracking
): Promise<void> {
  const startedAt = new Date();
  let userInputsProvided = 0;
  let userInputsRequired = 0;
  let userInputsConfigured = userInputs?.length || 0;
  let executionId: string | undefined;
  let orchestratorConfig: OrchestratorConfig | undefined;

  try {
    // Load test prompt
    const prompt = await TestPrompt.findOne({ promptId });
    if (!prompt) {
      throw new Error(`TestPrompt not found: ${promptId}`);
    }

    // Load orchestrator to get config
    const orchestrator = await Orchestrator.findById(orchestratorId);
    if (!orchestrator) {
      throw new Error(`Orchestrator not found: ${orchestratorId}`);
    }

    const config = orchestrator.config as OrchestratorConfig;
    if (!config?.agentConfigs) {
      throw new Error('Orchestrator config is missing required agentConfigs');
    }

    orchestratorConfig = {
      agentConfigs: config.agentConfigs,
      timeouts: {
        thought: config.timeouts?.thought || 60000,
        plan: config.timeouts?.plan || 60000,
        execute: config.timeouts?.execute || 300000,
        summary: config.timeouts?.summary || 60000,
        polling: config.timeouts?.polling || 2000,
      },
      errorHandling: config.errorHandling || 'fail',
      maxRetries: config.maxRetries || 0,
      enableMemory: config.enableMemory || false,
    };

    // Send test started event
    sendSSEEvent(res, OrchestratorEventType.TEST_STARTED, {
      runId,
      promptId,
      orchestratorId,
      startedAt: startedAt.toISOString(),
    });

    // Create execution record
    const execution = await OrchestratorExecution.create({
      orchestratorId: orchestrator._id,
      userQuery: prompt.query,
      conversationHistory: [],
      status: 'pending',
      results: {},
      timestamps: {},
    });

    executionId = execution._id ? execution._id.toString() : String(execution._id);

    logger.info(`[TestRunner Streaming] Starting test execution`, {
      runId,
      promptId,
      executionId,
      orchestratorId,
    });

    // Create a wrapper for res.write that transforms orchestration events to test events
    const originalWrite = res.write.bind(res);
    let isWrapping = false; // Flag to prevent recursion

    // Helper to send test event without recursion
    const sendTestEvent = (eventType: OrchestratorEventType, data: any) => {
      if (isWrapping) return; // Prevent recursion
      isWrapping = true;
      try {
        sendSSEEvent(res, eventType, data);
      } finally {
        isWrapping = false;
      }
    };

    // Intercept writes to transform events
    res.write = function(chunk: any) {
      if (isWrapping) {
        // If we're in the middle of sending a test event, just forward
        return originalWrite(chunk);
      }

      try {
        // Parse SSE event
        const chunkStr = chunk.toString();
        const lines = chunkStr.split('\n');
        
        for (let i = 0; i < lines.length; i++) {
          if (lines[i].startsWith('event: ')) {
            const eventType = lines[i].substring(7).trim();
            if (i + 1 < lines.length && lines[i + 1].startsWith('data: ')) {
              const dataStr = lines[i + 1].substring(6).trim();
              try {
                const data = JSON.parse(dataStr);
                
                // Transform orchestration events to test events
                if (eventType === OrchestratorEventType.THOUGHT) {
                  sendTestEvent(OrchestratorEventType.TEST_PHASE, {
                    runId,
                    executionId,
                    phase: 'thought',
                    data,
                    timestamp: new Date().toISOString(),
                  });
                } else if (eventType === OrchestratorEventType.PLAN) {
                  sendTestEvent(OrchestratorEventType.TEST_PHASE, {
                    runId,
                    executionId,
                    phase: 'plan',
                    data,
                    timestamp: new Date().toISOString(),
                  });
                } else if (eventType === OrchestratorEventType.STEP) {
                  sendTestEvent(OrchestratorEventType.TEST_PHASE, {
                    runId,
                    executionId,
                    phase: 'execution',
                    data,
                    timestamp: new Date().toISOString(),
                  });
                  
                  // Check if STEP event indicates user input is required
                  if (data.pendingInputs && Array.isArray(data.pendingInputs) && data.pendingInputs.length > 0) {
                    // Get taskId from execution if not in data
                    (async () => {
                      try {
                        if (!executionId) return;
                        const execution = await OrchestratorExecution.findById(executionId);
                        const taskId = data.taskId || (execution?.taskId ? String(execution.taskId) : null);
                        
                        if (taskId && userInputs && userInputs.length > 0) {
                          userInputsRequired++;
                          
                          sendTestEvent(OrchestratorEventType.TEST_USER_INPUT_REQUIRED, {
                            runId,
                            executionId,
                            taskId,
                            pendingInputs: data.pendingInputs || [],
                            timestamp: new Date().toISOString(),
                          });

                          const pendingInputs = data.pendingInputs || [];
                          const resolvedInputs = resolveUserInputs(pendingInputs, userInputs);
                          
                          if (resolvedInputs.length > 0) {
                            logger.info(`[TestRunner Streaming] Auto-providing ${resolvedInputs.length} user inputs from STEP event`, {
                              runId,
                              executionId,
                              taskId,
                              providedFields: resolvedInputs.map(i => i.field),
                            });

                            // Provide inputs asynchronously (don't block streaming)
                            provideUserInputs(taskId, resolvedInputs).then((result) => {
                              if (result.success) {
                                userInputsProvided += resolvedInputs.length;
                                logger.info(`[TestRunner Streaming] Successfully provided user inputs`, {
                                  runId,
                                  executionId,
                                  taskId,
                                });
                              } else {
                                logger.warn(`[TestRunner Streaming] Failed to provide user inputs: ${result.error}`, {
                                  runId,
                                  executionId,
                                  taskId,
                                });
                              }
                            }).catch((error) => {
                              logger.error(`[TestRunner Streaming] Error providing user inputs: ${error.message}`, {
                                runId,
                                executionId,
                                taskId,
                              });
                            });
                          } else {
                            logger.warn(`[TestRunner Streaming] Could not resolve user inputs from STEP event`, {
                              runId,
                              executionId,
                              taskId,
                              pendingInputs: pendingInputs.map((p: any) => ({ stepId: p.stepId, field: p.field })),
                              configuredInputs: userInputs.map((i: any) => ({ stepId: i.stepId, field: i.field })),
                            });
                          }
                        }
                      } catch (error: any) {
                        logger.error(`[TestRunner Streaming] Error handling STEP event user inputs: ${error.message}`, {
                          runId,
                          executionId,
                        });
                      }
                    })();
                  }
                } else if (eventType === OrchestratorEventType.SUMMARY) {
                  sendTestEvent(OrchestratorEventType.TEST_PHASE, {
                    runId,
                    executionId,
                    phase: 'summary',
                    data,
                    timestamp: new Date().toISOString(),
                  });
                } else if (eventType === OrchestratorEventType.USER_INPUT_REQUIRED) {
                  userInputsRequired++;
                  
                  sendTestEvent(OrchestratorEventType.TEST_USER_INPUT_REQUIRED, {
                    runId,
                    executionId,
                    taskId: data.taskId,
                    pendingInputs: data.pendingInputs || [],
                    timestamp: new Date().toISOString(),
                  });

                  // Automatically provide user inputs if available
                  if (userInputs && userInputs.length > 0 && data.taskId) {
                    const pendingInputs = data.pendingInputs || [];
                    const resolvedInputs = resolveUserInputs(pendingInputs, userInputs);
                    
                    if (resolvedInputs.length > 0) {
                      logger.info(`[TestRunner Streaming] Auto-providing ${resolvedInputs.length} user inputs`, {
                        runId,
                        executionId,
                        taskId: data.taskId,
                        providedFields: resolvedInputs.map(i => i.field),
                      });

                      // Provide inputs asynchronously (don't block streaming)
                      provideUserInputs(data.taskId, resolvedInputs).then((result) => {
                        if (result.success) {
                          userInputsProvided += resolvedInputs.length;
                          logger.info(`[TestRunner Streaming] Successfully provided user inputs`, {
                            runId,
                            executionId,
                            taskId: data.taskId,
                          });
                        } else {
                          logger.warn(`[TestRunner Streaming] Failed to provide user inputs: ${result.error}`, {
                            runId,
                            executionId,
                            taskId: data.taskId,
                          });
                        }
                      }).catch((error) => {
                        logger.error(`[TestRunner Streaming] Error providing user inputs: ${error.message}`, {
                          runId,
                          executionId,
                          taskId: data.taskId,
                        });
                      });
                    } else {
                      logger.warn(`[TestRunner Streaming] Could not resolve user inputs`, {
                        runId,
                        executionId,
                        taskId: data.taskId,
                        pendingInputs: pendingInputs.map((p: any) => ({ stepId: p.stepId, field: p.field })),
                        configuredInputs: userInputs.map((i: any) => ({ stepId: i.stepId, field: i.field })),
                      });
                    }
                  } else {
                    logger.warn(`[TestRunner Streaming] Cannot provide user inputs - missing data`, {
                      runId,
                      executionId,
                      hasUserInputs: !!(userInputs && userInputs.length > 0),
                      hasTaskId: !!data.taskId,
                      taskId: data.taskId,
                    });
                  }
                } else if (eventType === OrchestratorEventType.COMPLETE) {
                  // Handle completion asynchronously to avoid blocking
                  (async () => {
                    try {
                      if (!executionId) {
                        throw new Error('Execution ID not available');
                      }
                      
                      // Orchestration complete - determine test status
                      const execution = await OrchestratorExecution.findById(executionId);
                      if (!execution) {
                        throw new Error(`Execution not found: ${executionId}`);
                      }

                      // Collect metrics
                      await collectMetrics(executionId);
                      
                      const performanceMetrics = await PerformanceMetrics.findOne({ executionId });
                      const confidenceScores = await ConfidenceScore.find({ executionId });
                      const overallConfidence = confidenceScores
                        .find(c => c.phase === 'completed')?.scores.overall;

                      // Helper function to check for errors in phase results (same as in executeTestPrompt)
                      const checkPhaseErrors = (exec: any): { hasError: boolean; phase: string | null; errorMessage: string | null } => {
                        const results = exec?.results || {};
                        
                        // Check execution phase for errors
                        if (results.execution) {
                          const execResult = results.execution;
                          if (execResult.isError === true) {
                            const errorMsg = execResult.content?.[0]?.text || execResult.message || 'Error in execution phase';
                            return { hasError: true, phase: 'execution', errorMessage: errorMsg };
                          }
                          if (Array.isArray(execResult.content)) {
                            const errorContent = execResult.content.find((item: any) => item.isError === true || item.type === 'error');
                            if (errorContent) {
                              const errorMsg = errorContent.text || errorContent.message || 'Error in execution phase';
                              return { hasError: true, phase: 'execution', errorMessage: errorMsg };
                            }
                          }
                          if (execResult.error) {
                            const errorMsg = typeof execResult.error === 'string' 
                              ? execResult.error 
                              : execResult.error.message || 'Error in execution phase';
                            return { hasError: true, phase: 'execution', errorMessage: errorMsg };
                          }
                        }
                        
                        // Check summary phase for errors
                        if (results.summary) {
                          const summaryResult = results.summary;
                          if (typeof summaryResult === 'object' && summaryResult !== null) {
                            if (summaryResult.isError === true) {
                              const errorMsg = summaryResult.content?.[0]?.text || summaryResult.message || 'Error in summary phase';
                              return { hasError: true, phase: 'summary', errorMessage: errorMsg };
                            }
                            if (Array.isArray(summaryResult.content)) {
                              const errorContent = summaryResult.content.find((item: any) => item.isError === true || item.type === 'error');
                              if (errorContent) {
                                const errorMsg = errorContent.text || errorContent.message || 'Error in summary phase';
                                return { hasError: true, phase: 'summary', errorMessage: errorMsg };
                              }
                            }
                            if (summaryResult.error) {
                              const errorMsg = typeof summaryResult.error === 'string' 
                                ? summaryResult.error 
                                : summaryResult.error.message || 'Error in summary phase';
                              return { hasError: true, phase: 'summary', errorMessage: errorMsg };
                            }
                          }
                          if (typeof summaryResult === 'string' && summaryResult.toLowerCase().includes('error:')) {
                            return { hasError: true, phase: 'summary', errorMessage: summaryResult };
                          }
                        }
                        
                        return { hasError: false, phase: null, errorMessage: null };
                      };
                      
                      // Determine test status
                      const executionCode = execution.executionCode || '';
                      const phaseErrorCheck = checkPhaseErrors(execution);
                      
                      let status: 'passed' | 'failed' | 'error' | 'timeout';
                      let finalExecutionCode = executionCode;
                      let finalExecutionMessage = execution.executionMessage;
                      let errorInfo: { message: string; phase?: string } | undefined;
                      
                      // If there are phase errors, mark as failed even if execution status is completed
                      if (phaseErrorCheck.hasError) {
                        status = 'failed';
                        finalExecutionCode = phaseErrorCheck.phase === 'execution' 
                          ? ExecutionCode.EXECUTION_PHASE_ERROR 
                          : ExecutionCode.SUMMARY_PHASE_ERROR;
                        finalExecutionMessage = `Error in ${phaseErrorCheck.phase} phase: ${phaseErrorCheck.errorMessage}`;
                        errorInfo = {
                          message: phaseErrorCheck.errorMessage || `Error in ${phaseErrorCheck.phase} phase`,
                          phase: phaseErrorCheck.phase || undefined,
                        };
                      } else if (execution.status === 'completed' && executionCode === ExecutionCode.ORCHESTRATION_SUCCESS) {
                        status = 'passed';
                      } else if (execution.status === 'failed') {
                        if (executionCode === ExecutionCode.ORCHESTRATION_TIMEOUT) {
                          status = 'timeout';
                        } else if (executionCode === ExecutionCode.ORCHESTRATION_FAILED) {
                          status = 'failed';
                        } else {
                          status = 'error';
                        }
                      } else {
                        status = 'error';
                      }
                      
                      const success = status === 'passed';

                      const completedAt = new Date();
                      const latency = completedAt.getTime() - startedAt.getTime();
                      const phaseLatencies = (performanceMetrics?.execution.latency || {}) as any;

                      const testResult = {
                        promptId,
                        executionId,
                        status,
                        error: errorInfo,
                        metrics: {
                          latency,
                          phaseLatencies: {
                            thought: phaseLatencies.thought,
                            plan: phaseLatencies.plan,
                            execution: phaseLatencies.execution,
                            summary: phaseLatencies.summary,
                          },
                          tokenUsage: performanceMetrics?.resources.tokenUsage?.total,
                          cost: performanceMetrics?.resources.cost,
                        },
                        actualOutcome: {
                          success,
                          executionCode: finalExecutionCode,
                          executionMessage: finalExecutionMessage,
                        },
                        confidence: overallConfidence,
                        userInputsProvided,
                        userInputsRequired,
                        userInputsConfigured,
                        startedAt,
                        completedAt,
                      };

                      // Update TestRun
                      const testRun = await TestRun.findOne({ runId });
                      if (testRun) {
                        const testCaseResult: any = {
                          testCaseId: 'tc_001',
                          promptId,
                          executionId: new Types.ObjectId(executionId),
                          status,
                          confidence: overallConfidence,
                          metrics: testResult.metrics,
                          actualOutcome: testResult.actualOutcome,
                          userInputsProvided,
                          userInputsRequired,
                          userInputsConfigured,
                          startedAt,
                          completedAt,
                        };

                        const summary = {
                          total: 1,
                          passed: status === 'passed' ? 1 : 0,
                          failed: status === 'failed' ? 1 : 0,
                          error: status === 'error' ? 1 : 0,
                          timeout: status === 'timeout' ? 1 : 0,
                          successRate: status === 'passed' ? 100 : 0,
                          averageConfidence: overallConfidence || 0,
                          averageLatency: latency,
                          totalLatency: latency,
                          minLatency: latency,
                          maxLatency: latency,
                        };

                        await testRun.updateOne({
                          status: 'completed',
                          completedAt,
                          results: [testCaseResult],
                          summary,
                        });
                      }

                      // Send test complete event
                      sendTestEvent(OrchestratorEventType.TEST_COMPLETE, {
                        runId,
                        executionId,
                        status,
                        success,
                        result: testResult,
                        timestamp: new Date().toISOString(),
                      });
                    } catch (error: any) {
                      logger.error(`[TestRunner Streaming] Error processing completion: ${error.message}`);
                    }
                  })();
                } else if (eventType === OrchestratorEventType.ERROR) {
                  // Send error event
                  sendTestEvent(OrchestratorEventType.ERROR, {
                    runId,
                    executionId,
                    error: data.error || data.message,
                    timestamp: new Date().toISOString(),
                  });
                }
              } catch (parseError) {
                // If parsing fails, just forward the original chunk
                logger.warn(`[TestRunner Streaming] Failed to parse SSE event: ${parseError}`);
              }
            }
          }
        }

        // Forward original chunk (orchestration events)
        return originalWrite(chunk);
      } catch (error: any) {
        logger.error(`[TestRunner Streaming] Error processing SSE event: ${error.message}`);
        return originalWrite(chunk);
      }
    };

    // Run orchestrator pipeline with streaming
    const result = await runOrchestratorPipeline(
      executionId,
      orchestratorConfig,
      prompt.query,
      [],
      res, // Pass res for streaming
      'detailed'
    );

    // Pipeline complete - events already sent via res wrapper
    logger.info(`[TestRunner Streaming] Test execution completed`, {
      runId,
      executionId,
      status: result.executionCode,
    });

  } catch (error: any) {
    logger.error(`[TestRunner Streaming] Error executing test: ${error.message}`, {
      runId,
      executionId,
      error: error.message,
    });

    // Send error event
    sendSSEError(res, error, executionId);

    // Update TestRun with error
    const testRun = await TestRun.findOne({ runId });
    if (testRun) {
      await testRun.updateOne({
        status: 'failed',
        completedAt: new Date(),
        summary: {
          total: 1,
          passed: 0,
          failed: 1,
          error: 1,
          timeout: 0,
          successRate: 0,
          averageConfidence: 0,
          averageLatency: 0,
          totalLatency: 0,
          minLatency: 0,
          maxLatency: 0,
        },
      });
    }

    // Send test complete event with error
    sendSSEEvent(res, OrchestratorEventType.TEST_COMPLETE, {
      runId,
      executionId,
      status: 'error',
      success: false,
      error: error.message,
      timestamp: new Date().toISOString(),
    });
  }
}

/**
 * Execute a single test prompt
 */
export async function executeTestPrompt(
  promptId: string,
  orchestratorId: string,
  timeout: number,
  expectedOutcome?: any,
  userInputs?: Array<{
    stepId?: string;
    field: string;
    value: any;
    description?: string;
    order?: number;
  }>
): Promise<TestExecutionResult> {
    const startedAt = new Date();
  let userInputsProvided = 0;
  let userInputsRequired = 0;
  let userInputsConfigured = 0;
  
  try {
    // Load test prompt
    const prompt = await TestPrompt.findOne({ promptId });
    if (!prompt) {
      throw new Error(`TestPrompt not found: ${promptId}`);
    }
    
    // Use userInputs from parameter or from prompt
    const testPromptUserInputs = userInputs || prompt.userInputs || [];
    userInputsConfigured = testPromptUserInputs.length;
    
    // Execute orchestrator
    logger.info(`[TestRunner] Executing prompt: ${promptId}`, {
      query: prompt.query.substring(0, 100),
      orchestratorId,
      hasUserInputs: testPromptUserInputs.length > 0,
    });
    
    const executionResult = await orchestratorTools.execute_orchestration.handler({
      orchestratorId,
      userQuery: prompt.query,
      conversationHistory: [],
      stream: false,
      summaryFormat: 'detailed',
    });
    
    if (!executionResult || !executionResult.content || (executionResult as any).isError) {
      throw new Error(
        executionResult?.content?.[0]?.text || 'Execution failed'
      );
    }
    
    // Parse execution result to get executionId
    let executionId: string | undefined;
    try {
      const resultData = JSON.parse(executionResult.content[0].text);
      executionId = resultData.data?.executionId || resultData.executionId;
    } catch {
      // If parsing fails, try to wait a bit and check latest execution
      await new Promise(resolve => setTimeout(resolve, 1000));
      const latestExecution = await OrchestratorExecution.findOne({
        orchestratorId: new Types.ObjectId(orchestratorId),
      }).sort({ createdAt: -1 });
      executionId = latestExecution?._id ? latestExecution._id.toString() : undefined;
    }
    
    if (!executionId) {
      throw new Error('Could not determine execution ID');
    }
    
    // Monitor execution and handle user inputs
    const startTime = Date.now();
    const pollInterval = 2000;
    let execution: any = null;
    const maxUserInputIterations = 10; // Prevent infinite loops
    let userInputIterations = 0;
    
    while (Date.now() - startTime < timeout && userInputIterations < maxUserInputIterations) {
      // Check current execution status
      execution = await OrchestratorExecution.findById(executionId);
      
      if (!execution) {
        break;
      }
      
      // CRITICAL: Always check task status FIRST if execution has a taskId
      // This ensures we catch paused tasks even if execution says "completed"
      let taskStatus: any = null;
      if (execution.taskId) {
        taskStatus = await getTaskStatus(execution.taskId);
        logger.debug(`[TestRunner] Task status check for execution ${executionId}`, {
          taskId: execution.taskId,
          taskStatus: taskStatus?.status,
          isPaused: taskStatus?.isPaused,
          pendingInputsCount: taskStatus?.pendingInputs?.length || 0,
        });
      }
      
      // CRITICAL FIX: Check for user input requirements using real-time task status
      // Always check actual task status, not just execution status
      const inputCheck = await checkForUserInputRequired(executionId);
      
      // If task is paused, we MUST check for user inputs, even if inputCheck doesn't say so
      // This handles cases where the task is paused but the execution hasn't been updated yet
      const taskIsPaused = taskStatus?.isPaused === true;
      const hasPendingInputs = (taskStatus?.pendingInputs && taskStatus.pendingInputs.length > 0) ||
                               (inputCheck.pendingInputs && inputCheck.pendingInputs.length > 0);
      
      // Provide inputs if:
      // 1. Task is actually paused AND has pending inputs, OR
      // 2. Input check says input required AND task is paused
      if (taskIsPaused && hasPendingInputs) {
        userInputsRequired++;
        
        // Use pending inputs from task status if available, otherwise from inputCheck
        const pendingInputs = taskStatus?.pendingInputs || inputCheck.pendingInputs || [];
        // Use taskId from execution or inputCheck
        const finalTaskId = inputCheck.taskId || (execution.taskId ? String(execution.taskId) : null);
        
        logger.info(`[TestRunner] User input required for execution ${executionId}`, {
          executionStatus: execution.status,
          taskStatus: taskStatus?.status,
          taskIsPaused: taskIsPaused,
          pendingInputsCount: pendingInputs.length,
          hasTestInputs: testPromptUserInputs.length > 0,
          taskId: finalTaskId,
          pendingInputs: pendingInputs.map((p: any) => ({ stepId: p.stepId, field: p.field, description: p.description })),
          configuredInputs: testPromptUserInputs.map((i: any) => ({ stepId: i.stepId, field: i.field, hasValue: i.value !== undefined })),
        });
        
        // Resolve user inputs from test prompt configuration
        const resolvedInputs = resolveUserInputs(
          pendingInputs,
          testPromptUserInputs
        );
        
        logger.info(`[TestRunner] Resolved ${resolvedInputs.length} inputs from ${testPromptUserInputs.length} configured inputs`, {
          executionId,
          pendingInputs: pendingInputs.map((p: any) => ({ stepId: p.stepId, field: p.field })),
          resolvedInputs: resolvedInputs.map((r: any) => ({ stepId: r.stepId, field: r.field })),
        });
        
        if (resolvedInputs.length > 0 && finalTaskId) {
          // Provide user inputs automatically
          try {
            const provideResult = await provideUserInputs(finalTaskId, resolvedInputs);
            
            if (provideResult.success) {
              userInputsProvided++;
              userInputIterations++;
              logger.info(`[TestRunner] Successfully provided ${resolvedInputs.length} user inputs and task resumed`, {
                executionId,
                taskId: finalTaskId,
                taskStatusAfter: provideResult.taskStatus,
                providedFields: resolvedInputs.map(i => i.field),
                providedValues: resolvedInputs.map(i => ({ field: i.field, value: i.value })),
              });
              
              // Refresh task status after providing inputs
              if (finalTaskId) {
                taskStatus = await getTaskStatus(finalTaskId);
              }
              
              // Continue monitoring - task should be in_progress now
              // Don't break, continue monitoring to see if it completes or needs more inputs
              await new Promise(resolve => setTimeout(resolve, pollInterval));
              continue;
            } else {
              logger.warn(`[TestRunner] Failed to provide user inputs: ${provideResult.error}`, {
                executionId,
                taskId: finalTaskId,
                taskStatus: provideResult.taskStatus,
                error: provideResult.error,
              });
              // Continue monitoring - might recover or might have been provided manually
              await new Promise(resolve => setTimeout(resolve, pollInterval));
              continue;
            }
          } catch (error: any) {
            logger.error(`[TestRunner] Error providing user inputs: ${error.message}`, {
              executionId,
              taskId: finalTaskId,
              error: error.message,
            });
            // Continue monitoring - might recover
            await new Promise(resolve => setTimeout(resolve, pollInterval));
            continue;
          }
        } else {
          // No user inputs available in test prompt configuration
          // BUT: Try to use fallback matching - use any available input if field names are similar
          logger.warn(`[TestRunner] User input required but no exact matching inputs found. Attempting fallback matching...`, {
            executionId,
            taskId: finalTaskId,
            taskStatus: taskStatus?.status,
            pendingInputs: pendingInputs,
            availableInputs: testPromptUserInputs.map((i: any) => ({ stepId: i.stepId, field: i.field, value: i.value })),
          });
          
          // Try fallback: use first available input if we have any configured
          if (testPromptUserInputs.length > 0 && pendingInputs.length > 0) {
            const fallbackInputs = pendingInputs.map((pending: any, index: number) => {
              // Use input at same index, or first input if index out of bounds
              const testInput = testPromptUserInputs[Math.min(index, testPromptUserInputs.length - 1)];
              return {
                stepId: pending.stepId,
                field: pending.field,
                value: testInput.value,
              };
            });
            
            logger.info(`[TestRunner] Using fallback input matching - providing ${fallbackInputs.length} inputs`, {
              executionId,
              taskId: finalTaskId,
              fallbackInputs: fallbackInputs.map((i: any) => ({ stepId: i.stepId, field: i.field })),
            });
            
            try {
              if (!finalTaskId) {
                throw new Error('Task ID not available for providing user inputs');
              }
              const provideResult = await provideUserInputs(finalTaskId, fallbackInputs);
              
              if (provideResult.success) {
                userInputsProvided += fallbackInputs.length;
                userInputIterations++;
                logger.info(`[TestRunner] Successfully provided ${fallbackInputs.length} fallback inputs and task resumed`, {
                  executionId,
                  taskId: finalTaskId,
                  taskStatusAfter: provideResult.taskStatus,
                });
                
                // Refresh task status after providing inputs
                if (finalTaskId) {
                  taskStatus = await getTaskStatus(finalTaskId);
                }
                
                await new Promise(resolve => setTimeout(resolve, pollInterval));
                continue;
              } else {
                logger.warn(`[TestRunner] Failed to provide fallback inputs: ${provideResult.error}`, {
                  executionId,
                  taskId: finalTaskId,
                  error: provideResult.error,
                });
              }
            } catch (error: any) {
            logger.error(`[TestRunner] Error providing fallback inputs: ${error.message}`, {
              executionId,
              taskId: finalTaskId,
              error: error.message,
            });
            }
          }
          
          // Wait a bit and check again - might have been provided manually
          await new Promise(resolve => setTimeout(resolve, pollInterval));
          continue;
        }
      } else if (taskStatus && !taskStatus.isPaused) {
        // Task is not paused - check its status to decide what to do
        const taskId = execution.taskId || inputCheck.taskId;
        if (taskStatus.status === 'completed' || taskStatus.status === 'failed') {
          logger.info(`[TestRunner] Task is ${taskStatus.status}, breaking monitoring loop`, {
            executionId,
            taskId,
            taskStatus: taskStatus.status,
          });
          break;
        } else if (taskStatus.status === 'in_progress') {
          // Task is in progress - continue monitoring (might need more inputs later)
          logger.debug(`[TestRunner] Task is in_progress, continuing to monitor`, {
            executionId,
            taskId,
          });
          // Continue monitoring - don't break, task might pause again for more inputs
        } else {
          // Unknown task status - log and continue monitoring
          logger.debug(`[TestRunner] Task has unknown status: ${taskStatus.status}, continuing to monitor`, {
            executionId,
            taskId,
            taskStatus: taskStatus.status,
          });
        }
      } else if (inputCheck.requiresInput && !taskStatus?.isPaused) {
        // Input check says input required but task is not paused
        // This might be stale data - log and continue monitoring
        const taskId = execution.taskId || inputCheck.taskId;
        logger.debug(`[TestRunner] Input check indicates input required but task is not paused`, {
          executionId,
          taskId,
          taskStatus: taskStatus?.status,
          executionStatus: execution.status,
        });
      }
      
      // Check if execution is truly complete (no user input needed)
      // BUT: Always check task status first - if task is paused, we must continue monitoring
      if (taskStatus && taskStatus.isPaused) {
        // Task is paused - continue monitoring to provide inputs
        logger.debug(`[TestRunner] Task is paused, continuing to monitor for user input opportunity`, {
          executionId,
          taskId: execution.taskId,
          taskStatus: taskStatus.status,
          pendingInputsCount: taskStatus.pendingInputs?.length || 0,
        });
        await new Promise(resolve => setTimeout(resolve, pollInterval));
        continue;
      }
      
      // Only check if execution is complete if task is NOT paused
      if (isExecutionTrulyComplete(execution)) {
        logger.info(`[TestRunner] Execution truly complete and task is not paused, breaking monitoring loop`, {
          executionId,
          executionStatus: execution.status,
          taskStatus: taskStatus?.status,
        });
        break;
      }
      
      // Wait before next poll
      await new Promise(resolve => setTimeout(resolve, pollInterval));
    }
    
    // Final check for execution status
    if (!execution) {
      execution = await OrchestratorExecution.findById(executionId);
    }
    
    if (!execution) {
      return {
        promptId,
        executionId,
        status: 'timeout',
        metrics: {
          latency: timeout,
        },
        actualOutcome: {
          success: false,
          executionCode: 'timeout',
        },
        userInputsProvided,
        userInputsRequired,
        startedAt,
        completedAt: new Date(),
      };
    }
    
    // Check if we timed out
    if (Date.now() - startTime >= timeout) {
      return {
        promptId,
        executionId,
        status: 'timeout',
        metrics: {
          latency: timeout,
        },
        actualOutcome: {
          success: false,
          executionCode: 'timeout',
        },
        userInputsProvided,
        userInputsRequired,
        startedAt,
        completedAt: new Date(),
      };
    }
    
    // Collect metrics
    await collectMetrics(executionId);
    
    const performanceMetrics = await PerformanceMetrics.findOne({ executionId });
    const confidenceScores = await ConfidenceScore.find({ executionId });
    
    // Extract confidence
    const overallConfidence = confidenceScores
      .find(c => c.phase === 'completed')?.scores.overall;
    
    // Helper function to check for errors in phase results
    const checkPhaseErrors = (execution: any): { hasError: boolean; phase: string | null; errorMessage: string | null } => {
      const results = execution?.results || {};
      
      // Check execution phase for errors
      if (results.execution) {
        const execResult = results.execution;
        // Check for isError flag
        if (execResult.isError === true) {
          const errorMsg = execResult.content?.[0]?.text || execResult.message || 'Error in execution phase';
          return { hasError: true, phase: 'execution', errorMessage: errorMsg };
        }
        // Check for error in content array
        if (Array.isArray(execResult.content)) {
          const errorContent = execResult.content.find((item: any) => item.isError === true || item.type === 'error');
          if (errorContent) {
            const errorMsg = errorContent.text || errorContent.message || 'Error in execution phase';
            return { hasError: true, phase: 'execution', errorMessage: errorMsg };
          }
        }
        // Check for error property
        if (execResult.error) {
          const errorMsg = typeof execResult.error === 'string' 
            ? execResult.error 
            : execResult.error.message || 'Error in execution phase';
          return { hasError: true, phase: 'execution', errorMessage: errorMsg };
        }
      }
      
      // Check summary phase for errors
      if (results.summary) {
        const summaryResult = results.summary;
        // If summary is an object, check for errors
        if (typeof summaryResult === 'object' && summaryResult !== null) {
          if (summaryResult.isError === true) {
            const errorMsg = summaryResult.content?.[0]?.text || summaryResult.message || 'Error in summary phase';
            return { hasError: true, phase: 'summary', errorMessage: errorMsg };
          }
          // Check for error in content array
          if (Array.isArray(summaryResult.content)) {
            const errorContent = summaryResult.content.find((item: any) => item.isError === true || item.type === 'error');
            if (errorContent) {
              const errorMsg = errorContent.text || errorContent.message || 'Error in summary phase';
              return { hasError: true, phase: 'summary', errorMessage: errorMsg };
            }
          }
          // Check for error property
          if (summaryResult.error) {
            const errorMsg = typeof summaryResult.error === 'string' 
              ? summaryResult.error 
              : summaryResult.error.message || 'Error in summary phase';
            return { hasError: true, phase: 'summary', errorMessage: errorMsg };
          }
        }
        // If summary is a string, check if it contains error indicators
        if (typeof summaryResult === 'string' && summaryResult.toLowerCase().includes('error:')) {
          return { hasError: true, phase: 'summary', errorMessage: summaryResult };
        }
      }
      
      return { hasError: false, phase: null, errorMessage: null };
    };
    
    // Check for phase errors
    const phaseErrorCheck = checkPhaseErrors(execution);
    
    // Determine status based on executionCode and phase errors
    // Map execution codes to test statuses
    const executionCode = execution.executionCode || '';
    logger.info(`[TestRunner] Determining test status`, {
      executionId,
      executionStatus: execution.status,
      executionCode,
      hasExecutionCode: !!execution.executionCode,
      phaseError: phaseErrorCheck,
    });
    
    let status: 'passed' | 'failed' | 'error' | 'timeout';
    let success: boolean;
    let finalExecutionCode = executionCode;
    let finalExecutionMessage = execution.executionMessage;
    let errorInfo: { message: string; phase?: string } | undefined;
    
    // If there are phase errors, mark as failed even if execution status is completed
    if (phaseErrorCheck.hasError) {
      status = 'failed';
      success = false;
      finalExecutionCode = phaseErrorCheck.phase === 'execution' 
        ? ExecutionCode.EXECUTION_PHASE_ERROR 
        : ExecutionCode.SUMMARY_PHASE_ERROR;
      finalExecutionMessage = `Error in ${phaseErrorCheck.phase} phase: ${phaseErrorCheck.errorMessage}`;
      errorInfo = {
        message: phaseErrorCheck.errorMessage || `Error in ${phaseErrorCheck.phase} phase`,
        phase: phaseErrorCheck.phase || undefined,
      };
    } else if (execution.status === 'completed' && executionCode === ExecutionCode.ORCHESTRATION_SUCCESS) {
      status = 'passed';
      success = true;
    } else if (execution.status === 'failed') {
      if (executionCode === ExecutionCode.ORCHESTRATION_TIMEOUT) {
        status = 'timeout';
        success = false;
      } else if (executionCode === ExecutionCode.ORCHESTRATION_FAILED) {
        status = 'failed';
        success = false;
      } else {
        status = 'error';
        success = false;
      }
    } else {
      // Status is not completed or failed, or executionCode doesn't match expected values
      status = 'error';
      success = false;
    }
    
    logger.info(`[TestRunner] Test status determined`, {
      executionId,
      finalStatus: status,
      success,
      executionCode: finalExecutionCode,
      executionStatus: execution.status,
      phaseError: phaseErrorCheck,
    });
    
    // Calculate metrics
    const latency = execution.completedAt
      ? execution.completedAt.getTime() - execution.startedAt.getTime()
      : timeout;
    
    const phaseLatencies = (performanceMetrics?.execution.latency || {}) as any;
    
    const result: TestExecutionResult = {
      promptId,
      executionId,
      status,
      metrics: {
        latency,
        phaseLatencies: {
          thought: phaseLatencies.thought,
          plan: phaseLatencies.plan,
          execution: phaseLatencies.execution,
          summary: phaseLatencies.summary,
        },
        tokenUsage: performanceMetrics?.resources.tokenUsage?.total,
        cost: performanceMetrics?.resources.cost,
      },
      actualOutcome: {
        success,
        executionCode: finalExecutionCode,
        executionMessage: finalExecutionMessage,
      },
      confidence: overallConfidence,
      userInputsProvided,
      userInputsRequired,
      userInputsConfigured,
      error: errorInfo,
      startedAt,
      completedAt: new Date(),
    };
    
    // Update TestPrompt stats
    await updatePromptStats(promptId, result);
    
    return result;
    
  } catch (error: any) {
    logger.error(`[TestRunner] Error executing prompt ${promptId}:`, error);
    
    return {
      promptId,
      status: 'error',
      metrics: {
        latency: Date.now() - startedAt.getTime(),
      },
      actualOutcome: {
        success: false,
        executionCode: 'error',
        executionMessage: error.message,
      },
      userInputsProvided,
      userInputsRequired,
      error: {
        message: error.message,
      },
      startedAt,
      completedAt: new Date(),
    };
  }
}

/**
 * Simple semaphore for concurrency control
 */
class Semaphore {
  private permits: number;
  private waitQueue: Array<() => void> = [];
  
  constructor(permits: number) {
    this.permits = permits;
  }
  
  async acquire(): Promise<void> {
    if (this.permits > 0) {
      this.permits--;
      return;
    }
    
    return new Promise((resolve) => {
      this.waitQueue.push(resolve);
    });
  }
  
  release(): void {
    if (this.waitQueue.length > 0) {
      const resolve = this.waitQueue.shift()!;
      resolve();
    } else {
      this.permits++;
    }
  }
}

/**
 * Execute multiple test prompts
 */
export async function executeTestPrompts(
  promptIds: string[],
  orchestratorId: string,
  config: ExecutionConfig,
  onProgress?: (progress: ExecutionProgress) => void
): Promise<TestExecutionResult[]> {
  const results: TestExecutionResult[] = [];
  const total = promptIds.length;
  
  logger.info(`[TestRunner] Starting bulk execution`, {
    total,
    parallel: config.parallel,
    maxConcurrent: config.maxConcurrent,
  });
  
  if (config.parallel) {
    // Parallel execution with concurrency limit
    const semaphore = new Semaphore(config.maxConcurrent);
    const promises = promptIds.map(async (promptId) => {
      await semaphore.acquire();
      try {
        const result = await executeTestPrompt(
          promptId,
          orchestratorId,
          config.timeout
        );
        results.push(result);
        
        // Report progress
        if (onProgress) {
          onProgress({
            total,
            completed: results.length,
            passed: results.filter(r => r.status === 'passed').length,
            failed: results.filter(r => r.status === 'failed').length,
            error: results.filter(r => r.status === 'error').length,
            timeout: results.filter(r => r.status === 'timeout').length,
            current: promptId,
          });
        }
      } catch (error: any) {
        if (!config.continueOnError) {
          throw error;
        }
        logger.error(`[TestRunner] Error in parallel execution:`, error);
      } finally {
        semaphore.release();
      }
    });
    
    await Promise.all(promises);
    
  } else {
    // Sequential execution
    for (const promptId of promptIds) {
      try {
        const result = await executeTestPrompt(
          promptId,
          orchestratorId,
          config.timeout
        );
        results.push(result);
        
        // Report progress
        if (onProgress) {
          onProgress({
            total,
            completed: results.length,
            passed: results.filter(r => r.status === 'passed').length,
            failed: results.filter(r => r.status === 'failed').length,
            error: results.filter(r => r.status === 'error').length,
            timeout: results.filter(r => r.status === 'timeout').length,
            current: promptId,
          });
        }
        
        // Stop on error if continueOnError is false
        if (result.status === 'error' && !config.continueOnError) {
          break;
        }
      } catch (error: any) {
        if (!config.continueOnError) {
          throw error;
        }
        logger.error(`[TestRunner] Error in sequential execution:`, error);
      }
    }
  }
  
  logger.info(`[TestRunner] Bulk execution completed`, {
    total,
    completed: results.length,
    passed: results.filter(r => r.status === 'passed').length,
  });
  
  return results;
}

