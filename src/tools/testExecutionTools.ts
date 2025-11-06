import { z } from 'zod';
import { zodToJsonSchema } from 'zod-to-json-schema';
import { TestRun, TestSuite, TestPrompt, OrchestratorExecution, PerformanceMetrics, ConfidenceScore, PerformanceBaseline } from '../models/index.js';
import { Types } from 'mongoose';
import {
  createSuccessResponse,
  createErrorResponse,
  handleToolError,
  getHandler,
} from '../utils/toolHelpers.js';
import {
  runTestSuiteSchema,
  runTestPromptSchema,
  getTestRunSchema,
  listTestRunsSchema,
  bulkExecutePromptsSchema,
  provideTestUserInputSchema,
} from './schemas/testExecutionSchemas.js';
import { logger } from '../utils/logger.js';
import { orchestratorTools } from './orchestratorTools.js';
import { collectMetrics } from '../utils/metricsCollector.js';
import { executeTestPrompts, ExecutionConfig, executeTestPrompt, executeTestPromptStreaming } from '../utils/testRunner.js';
import { callMcpTool } from '../utils/mcpClient.js';
import { config } from '../config.js';
// Note: setupSSEHeaders is not needed here - headers are set by the MCP server route handler
import { compareTestRuns, createBaseline, checkRegression } from '../utils/testComparison.js';
import {
  compareTestRunsSchema,
  createBaselineSchema,
  checkRegressionSchema,
} from './schemas/testComparisonSchemas.js';

/**
 * Calculate summary statistics from test results
 */
function calculateSummary(results: any[]): any {
  const total = results.length;
  const passed = results.filter(r => r.status === 'passed').length;
  const failed = results.filter(r => r.status === 'failed').length;
  const error = results.filter(r => r.status === 'error').length;
  const timeout = results.filter(r => r.status === 'timeout').length;
  
  const latencies = results.map(r => r.metrics.latency);
  const confidences = results
    .filter(r => r.confidence !== undefined)
    .map(r => r.confidence);
  
  return {
    total,
    passed,
    failed,
    error,
    timeout,
    successRate: total > 0 ? (passed / total) * 100 : 0,
    averageConfidence: confidences.length > 0
      ? confidences.reduce((a, b) => a + b, 0) / confidences.length
      : 0,
    averageLatency: latencies.length > 0
      ? latencies.reduce((a, b) => a + b, 0) / latencies.length
      : 0,
    totalLatency: latencies.reduce((a, b) => a + b, 0),
    minLatency: latencies.length > 0 ? Math.min(...latencies) : 0,
    maxLatency: latencies.length > 0 ? Math.max(...latencies) : 0,
  };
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

// ========== Test Execution Tools ==========
export const testExecutionTools = {
  run_test_suite: {
    description: 'Execute a test suite against an orchestrator',
    inputSchema: zodToJsonSchema(runTestSuiteSchema, { $refStrategy: 'none' }),
    handler: async (args: z.infer<typeof runTestSuiteSchema>) => {
      try {
        const validatedArgs = runTestSuiteSchema.parse(args);
        const { suiteId, orchestratorId, config } = validatedArgs;
        
        // Load test suite
        const suite = await TestSuite.findOne({ suiteId });
        if (!suite) {
          return createErrorResponse(`TestSuite not found: ${suiteId}`);
        }
        
        // Create TestRun record
        const runId = `run_${Date.now()}_${Math.random().toString(36).substring(7)}`;
        const testRun = await TestRun.create({
          runId,
          suiteId,
          suiteVersion: suite.version,
          orchestratorId: new Types.ObjectId(orchestratorId),
          status: 'running',
          startedAt: new Date(),
          config: {
            parallel: config?.parallel || false,
            maxConcurrent: config?.maxConcurrent || 1,
            timeout: config?.timeout || 300000,
            continueOnError: config?.continueOnError !== false,
          },
          results: [],
          summary: {
            total: suite.testCases.length,
            passed: 0,
            failed: 0,
            error: 0,
            timeout: 0,
            successRate: 0,
            averageConfidence: 0,
            averageLatency: 0,
            totalLatency: 0,
            minLatency: 0,
            maxLatency: 0,
          },
        });
        
        logger.info(`[run_test_suite] Starting suite execution: ${suiteId} with ${suite.testCases.length} test cases`);
        
        // Execute test cases
        const results: any[] = [];
        const timeout = config?.timeout || 300000;
        
        for (const testCase of suite.testCases) {
          try {
            // Load test prompt to get user inputs
            const testPrompt = await TestPrompt.findOne({ promptId: testCase.promptId });
            const userInputs = testPrompt?.userInputs;
            
            // Use executeTestPrompt which handles user inputs automatically
            const result = await executeTestPrompt(
              testCase.promptId,
              orchestratorId,
              timeout,
              testCase.expectedOutcome || testPrompt?.expectedOutcome,
              userInputs
            );
            
            // Convert to TestCaseResult format
            const testCaseResult: any = {
              testCaseId: testCase.id,
              promptId: result.promptId,
              executionId: result.executionId ? new Types.ObjectId(result.executionId) : undefined,
              status: result.status,
              confidence: result.confidence,
              metrics: {
                latency: result.metrics.latency,
                phaseLatencies: result.metrics.phaseLatencies,
                tokenUsage: result.metrics.tokenUsage,
                cost: result.metrics.cost,
              },
              actualOutcome: result.actualOutcome,
              userInputsProvided: result.userInputsProvided,
              userInputsRequired: result.userInputsRequired,
              userInputsConfigured: result.userInputsConfigured,
              error: result.error,
              startedAt: result.startedAt,
              completedAt: result.completedAt,
            };
            
            results.push(testCaseResult);
            
          } catch (error: any) {
            logger.error(`[run_test_suite] Error executing test case ${testCase.id}:`, error);
            
            if (config?.continueOnError !== false) {
              results.push({
                testCaseId: testCase.id,
                promptId: testCase.promptId,
                status: 'error',
                metrics: {
                  latency: 0,
                },
                actualOutcome: {
                  success: false,
                  executionCode: 'error',
                  executionMessage: error.message,
                },
                error: {
                  message: error.message,
                  stack: error.stack,
                },
                startedAt: new Date(),
                completedAt: new Date(),
              });
            } else {
              throw error;
            }
          }
        }
        
        // Calculate summary
        const summary = calculateSummary(results);
        
        // Update TestRun
        await testRun.updateOne({
          status: 'completed',
          completedAt: new Date(),
          results,
          summary,
        });
        
        logger.info(`[run_test_suite] Suite execution completed: ${suiteId} - ${summary.passed}/${summary.total} passed`);
        
        return createSuccessResponse({
          runId,
          suiteId,
          status: 'completed',
          summary,
          results,
        });
        
      } catch (error: any) {
        logger.error('[run_test_suite] Error:', error);
        return handleToolError(error, 'running test suite');
      }
    },
  },

  run_test_prompt: {
    description: 'Execute a single test prompt against an orchestrator',
    inputSchema: zodToJsonSchema(runTestPromptSchema, { $refStrategy: 'none' }),
    handler: async (args: z.infer<typeof runTestPromptSchema>, res?: any) => {
      try {
        const validatedArgs = runTestPromptSchema.parse(args);
        const { promptId, orchestratorId, timeout = 300000, stream = false } = validatedArgs;
        
        // Load test prompt
        const prompt = await TestPrompt.findOne({ promptId });
        if (!prompt) {
          return createErrorResponse(`TestPrompt not found: ${promptId}`);
        }
        
        // Create TestRun record (no suiteId)
        const runId = `run_${Date.now()}_${Math.random().toString(36).substring(7)}`;
        const testRun = await TestRun.create({
          runId,
          orchestratorId: new Types.ObjectId(orchestratorId),
          status: 'running',
          startedAt: new Date(),
          results: [],
          summary: {
            total: 1,
            passed: 0,
            failed: 0,
            error: 0,
            timeout: 0,
            successRate: 0,
            averageConfidence: 0,
            averageLatency: 0,
            totalLatency: 0,
            minLatency: 0,
            maxLatency: 0,
          },
        });
        
        logger.info(`[run_test_prompt] Starting prompt execution: ${promptId}, runId: ${runId}, stream: ${stream}`);
        
        // If streaming (res is provided), stream directly to response
        if (res && stream) {
          try {
            // Note: SSE headers are already set by the MCP server route handler
            // Do NOT call setupSSEHeaders here as it will cause "Cannot set headers after they are sent" error
            
            // Execute with streaming
            await executeTestPromptStreaming(
              promptId,
              orchestratorId,
              timeout,
              prompt.expectedOutcome,
              prompt.userInputs,
              res,
              runId
            );
            
            // No return value - streaming is handled via res, route handler will call res.end()
            return;
          } catch (error: any) {
            logger.error(`[run_test_prompt] Streaming error: ${error.message}`, error);
            // Send error via SSE if res is available
            if (res) {
              const { sendSSEError } = await import('../utils/orchestratorStreamer.js');
              sendSSEError(res, error);
            }
            // Don't return anything - let route handler manage the response
            return;
          }
        }
        
        // Non-streaming: Execute in background - don't wait for completion
        // Return runId immediately so frontend can poll for status
        executeTestPrompt(
          promptId,
          orchestratorId,
          timeout,
          prompt.expectedOutcome,
          prompt.userInputs // Pass user inputs from test prompt
        ).then((result) => {
          // Convert result to TestCaseResult format
          const testCaseResult: any = {
            testCaseId: 'tc_001',
            promptId: result.promptId,
            executionId: result.executionId ? new Types.ObjectId(result.executionId) : undefined,
            status: result.status,
            confidence: result.confidence,
            metrics: {
              latency: result.metrics.latency,
              phaseLatencies: result.metrics.phaseLatencies,
              tokenUsage: result.metrics.tokenUsage,
              cost: result.metrics.cost,
            },
            actualOutcome: result.actualOutcome,
            userInputsProvided: result.userInputsProvided,
            userInputsRequired: result.userInputsRequired,
            userInputsConfigured: result.userInputsConfigured,
            error: result.error,
            startedAt: result.startedAt,
            completedAt: result.completedAt,
          };
          
          // Calculate summary
          const summary = calculateSummary([testCaseResult]);
          
          // Update TestRun
          testRun.updateOne({
            status: 'completed',
            completedAt: new Date(),
            results: [testCaseResult],
            summary,
          }).catch((err) => {
            logger.error(`[run_test_prompt] Error updating test run: ${err}`);
          });
          
          logger.info(`[run_test_prompt] Prompt execution completed: ${promptId} - ${result.status}`);
        }).catch((error) => {
          logger.error(`[run_test_prompt] Execution error: ${error}`);
          // Update TestRun with error status
          testRun.updateOne({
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
            results: [{
              testCaseId: 'tc_001',
              promptId,
              status: 'failed',
              error: error.message,
              startedAt: new Date(),
              completedAt: new Date(),
            }],
          }).catch((err) => {
            logger.error(`[run_test_prompt] Error updating failed test run: ${err}`);
          });
        });
        
        // Return runId immediately so frontend can poll for status
        return createSuccessResponse({
          runId,
          status: 'running',
          message: 'Test execution started. Poll for status using get_test_run.',
        });
        
      } catch (error: any) {
        logger.error('[run_test_prompt] Error:', error);
        return handleToolError(error, 'running test prompt');
      }
    },
  },

  get_test_run: {
    description: 'Get a test run by runId',
    inputSchema: zodToJsonSchema(getTestRunSchema, { $refStrategy: 'none' }),
    handler: async (args: z.infer<typeof getTestRunSchema>) => {
      try {
        const validatedArgs = getTestRunSchema.parse(args);
        return getHandler(TestRun, { runId: validatedArgs.runId }, validatedArgs.runId, 'TestRun');
      } catch (error: any) {
        return handleToolError(error, 'getting test run');
      }
    },
  },

  list_test_runs: {
    description: 'List test runs with optional filters',
    inputSchema: zodToJsonSchema(listTestRunsSchema, { $refStrategy: 'none' }),
    handler: async (args: z.infer<typeof listTestRunsSchema>) => {
      try {
        const validatedArgs = listTestRunsSchema.parse(args);
        const {
          suiteId,
          orchestratorId,
          status,
          startDate,
          endDate,
          limit = 50,
          skip = 0,
          sortBy = 'startedAt',
          sortOrder = 'desc',
        } = validatedArgs;
        
        // Build filter
        const filter: Record<string, any> = {};
        if (suiteId) {
          filter.suiteId = suiteId;
        }
        if (orchestratorId) {
          filter.orchestratorId = new Types.ObjectId(orchestratorId);
        }
        if (status) {
          filter.status = status;
        }
        if (startDate || endDate) {
          filter.startedAt = {};
          if (startDate) {
            filter.startedAt.$gte = new Date(startDate);
          }
          if (endDate) {
            filter.startedAt.$lte = new Date(endDate);
          }
        }
        
        // Build sort
        const sort: Record<string, 1 | -1> = {};
        if (sortBy === 'successRate') {
          sort['summary.successRate'] = sortOrder === 'asc' ? 1 : -1;
        } else if (sortBy === 'averageLatency') {
          sort['summary.averageLatency'] = sortOrder === 'asc' ? 1 : -1;
        } else {
          sort.startedAt = sortOrder === 'asc' ? 1 : -1;
        }
        
        const runs = await TestRun.find(filter)
          .sort(sort)
          .limit(limit)
          .skip(skip)
          .lean();
        
        const total = await TestRun.countDocuments(filter);
        
        logger.info(`[list_test_runs] Found ${runs.length} runs (total: ${total})`);
        
        return createSuccessResponse({
          runs,
          total,
          limit,
          skip,
          hasMore: skip + limit < total,
        });
      } catch (error: any) {
        logger.error('[list_test_runs] Error:', error);
        return handleToolError(error, 'listing test runs');
      }
    },
  },

  bulk_execute_prompts: {
    description: 'Execute multiple test prompts directly without a test suite',
    inputSchema: zodToJsonSchema(bulkExecutePromptsSchema, { $refStrategy: 'none' }),
    handler: async (args: z.infer<typeof bulkExecutePromptsSchema>) => {
      try {
        const validatedArgs = bulkExecutePromptsSchema.parse(args);
        const { promptIds, orchestratorId, config } = validatedArgs;
        
        // Create TestRun record
        const runId = `run_${Date.now()}_${Math.random().toString(36).substring(7)}`;
        const testRun = await TestRun.create({
          runId,
          orchestratorId: new Types.ObjectId(orchestratorId),
          status: 'running',
          startedAt: new Date(),
          config: {
            parallel: config?.parallel || false,
            maxConcurrent: config?.maxConcurrent || 1,
            timeout: config?.timeout || 300000,
            continueOnError: config?.continueOnError !== false,
          },
          results: [],
          summary: {
            total: promptIds.length,
            passed: 0,
            failed: 0,
            error: 0,
            timeout: 0,
            successRate: 0,
            averageConfidence: 0,
            averageLatency: 0,
            totalLatency: 0,
            minLatency: 0,
            maxLatency: 0,
          },
        });
        
        logger.info(`[bulk_execute_prompts] Starting bulk execution: ${promptIds.length} prompts`);
        
        // Execute prompts
        const executionConfig: ExecutionConfig = {
          parallel: config?.parallel || false,
          maxConcurrent: config?.maxConcurrent || 1,
          timeout: config?.timeout || 300000,
          continueOnError: config?.continueOnError !== false,
        };
        
        const results = await executeTestPrompts(
          promptIds,
          orchestratorId,
          executionConfig
        );
        
        // Convert to TestCaseResult format
        const testCaseResults: any[] = results.map((result, index) => ({
          testCaseId: `tc_${index + 1}`,
          promptId: result.promptId,
          executionId: result.executionId ? new Types.ObjectId(result.executionId) : undefined,
          status: result.status,
          userInputsProvided: result.userInputsProvided,
          userInputsRequired: result.userInputsRequired,
          userInputsConfigured: result.userInputsConfigured,
          confidence: result.confidence,
          metrics: result.metrics,
          actualOutcome: result.actualOutcome,
          error: result.error,
          startedAt: result.startedAt,
          completedAt: result.completedAt,
        }));
        
        // Calculate summary
        const summary = calculateSummary(testCaseResults);
        
        // Update TestRun
        await testRun.updateOne({
          status: 'completed',
          completedAt: new Date(),
          results: testCaseResults,
          summary,
        });
        
        logger.info(`[bulk_execute_prompts] Bulk execution completed: ${summary.passed}/${summary.total} passed`);
        
        return createSuccessResponse({
          runId,
          status: 'completed',
          summary,
          results: testCaseResults,
        });
        
      } catch (error: any) {
        logger.error('[bulk_execute_prompts] Error:', error);
        return handleToolError(error, 'bulk executing prompts');
      }
    },
  },

  compare_test_runs: {
    description: 'Compare two test runs and return detailed comparison',
    inputSchema: zodToJsonSchema(compareTestRunsSchema, { $refStrategy: 'none' }),
    handler: async (args: z.infer<typeof compareTestRunsSchema>) => {
      try {
        const validatedArgs = compareTestRunsSchema.parse(args);
        const comparison = await compareTestRuns(validatedArgs.runId1, validatedArgs.runId2);
        
        logger.info(`[compare_test_runs] Compared runs: ${validatedArgs.runId1} vs ${validatedArgs.runId2}`);
        
        return createSuccessResponse(comparison);
      } catch (error: any) {
        logger.error('[compare_test_runs] Error:', error);
        return handleToolError(error, 'comparing test runs');
      }
    },
  },

  create_baseline: {
    description: 'Mark a test run as a baseline for future comparisons',
    inputSchema: zodToJsonSchema(createBaselineSchema, { $refStrategy: 'none' }),
    handler: async (args: z.infer<typeof createBaselineSchema>) => {
      try {
        const validatedArgs = createBaselineSchema.parse(args);
        await createBaseline(validatedArgs.runId, validatedArgs.label, validatedArgs.description);
        
        // Get the created baseline
        const testRun = await TestRun.findOne({ runId: validatedArgs.runId });
        if (!testRun) {
          return createErrorResponse(`TestRun not found: ${validatedArgs.runId}`);
        }
        
        const baseline = await PerformanceBaseline.findOne({
          orchestratorId: testRun.orchestratorId,
          name: validatedArgs.label,
        }).sort({ createdAt: -1 });
        
        logger.info(`[create_baseline] Created baseline: ${validatedArgs.label} from run: ${validatedArgs.runId}`);
        
        return createSuccessResponse({
          baselineId: baseline?._id ? baseline._id.toString() : undefined,
          runId: validatedArgs.runId,
          label: validatedArgs.label,
          message: 'Baseline created successfully',
        });
      } catch (error: any) {
        logger.error('[create_baseline] Error:', error);
        return handleToolError(error, 'creating baseline');
      }
    },
  },

  check_regression: {
    description: 'Check if a test run regressed compared to a baseline',
    inputSchema: zodToJsonSchema(checkRegressionSchema, { $refStrategy: 'none' }),
    handler: async (args: z.infer<typeof checkRegressionSchema>) => {
      try {
        const validatedArgs = checkRegressionSchema.parse(args);
        const result = await checkRegression(validatedArgs.runId, validatedArgs.baselineId);
        
        logger.info(`[check_regression] Checked regression: ${validatedArgs.runId} vs baseline ${validatedArgs.baselineId}`, {
          regressed: result.regressed,
          severity: result.regressionDetails.severity,
        });
        
        return createSuccessResponse(result);
      } catch (error: any) {
        logger.error('[check_regression] Error:', error);
        return handleToolError(error, 'checking regression');
      }
    },
  },

  provide_test_user_input: {
    description: 'Provide user inputs manually to a paused test execution',
    inputSchema: zodToJsonSchema(provideTestUserInputSchema, { $refStrategy: 'none' }),
    handler: async (args: z.infer<typeof provideTestUserInputSchema>) => {
      try {
        const validatedArgs = provideTestUserInputSchema.parse(args);
        const { executionId, userInputs } = validatedArgs;
        
        // Get execution record
        const execution = await OrchestratorExecution.findById(executionId);
        if (!execution) {
          return createErrorResponse(`Execution not found: ${executionId}`);
        }
        
        // Check if execution is in a state that requires user input
        const executionResults = execution.results?.execution || execution.results;
        const requiresInput = executionResults?.requiresUserInput || false;
        
        if (!requiresInput && !execution.taskId) {
          return createErrorResponse(`Execution ${executionId} does not require user input or is not in a paused state`);
        }
        
        // Get taskId from execution
        const taskId = execution.taskId;
        if (!taskId) {
          return createErrorResponse(`Execution ${executionId} does not have an associated task`);
        }
        
        // Check actual task status before providing inputs
        const taskResult = await callMcpTool(
          config.agentMcpServerUrl,
          'get_task',
          { id: taskId },
          { timeout: 10000 }
        );
        
        if (!taskResult.success || !taskResult.data) {
          return createErrorResponse(`Failed to get task status: ${taskResult.error?.message || 'Unknown error'}`);
        }
        
        const task = taskResult.data.task || taskResult.data;
        const taskStatus = task.status || task.task?.status || task.data?.status;
        
        if (taskStatus !== 'paused') {
          return createErrorResponse(
            `Task ${taskId} is not paused. Current status: ${taskStatus}. Cannot provide user inputs.`
          );
        }
        
        // Provide user inputs via MCP call to agents-mcp-server
        logger.info(`[provide_test_user_input] Providing user inputs to execution ${executionId}`, {
          taskId,
          taskStatus,
          inputCount: userInputs.length,
        });
        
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
          return createErrorResponse(
            `Failed to provide user inputs: ${result.error?.message || 'Unknown error'}`
          );
        }
        
        // Wait a bit and verify task resumed
        await new Promise(resolve => setTimeout(resolve, 2000));
        
        const verifyTaskResult = await callMcpTool(
          config.agentMcpServerUrl,
          'get_task',
          { id: taskId },
          { timeout: 10000 }
        );
        
        const verifyTask = verifyTaskResult.success && verifyTaskResult.data
          ? (verifyTaskResult.data.task || verifyTaskResult.data)
          : null;
        const verifyStatus = verifyTask?.status || verifyTask?.task?.status;
        
        logger.info(`[provide_test_user_input] Successfully provided user inputs to execution ${executionId}`, {
          taskId,
          statusBefore: taskStatus,
          statusAfter: verifyStatus,
          inputsProvided: userInputs.length,
        });
        
        return createSuccessResponse({
          executionId,
          taskId,
          userInputsProvided: userInputs.length,
          taskStatusBefore: taskStatus,
          taskStatusAfter: verifyStatus,
          message: `User inputs provided successfully. Task status: ${taskStatus} -> ${verifyStatus || 'unknown'}`,
        });
      } catch (error: any) {
        logger.error('[provide_test_user_input] Error:', error);
        return handleToolError(error, 'providing user input');
      }
    },
  },
};

