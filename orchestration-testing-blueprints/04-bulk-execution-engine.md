# Bulk Execution Engine Blueprint

## Overview

Bulk execution engine for running multiple test prompts in parallel or sequentially, with timeout handling, error recovery, progress tracking, and comprehensive metrics collection.

## Purpose

- Execute multiple test prompts efficiently
- Support parallel and sequential execution modes
- Handle timeouts and errors gracefully
- Track execution progress
- Collect metrics for each execution
- Update TestPrompt statistics
- Provide real-time progress updates

## Core Components

### TestRunner Utility

Main execution engine that orchestrates bulk test execution.

```typescript
// src/utils/testRunner.ts

import { OrchestratorExecution, PerformanceMetrics, ConfidenceScore } from '../models/index.js';
import { execute_orchestration } from '../tools/orchestratorTools.js';
import { collectMetrics } from './metricsCollector.js';
import { TestPrompt, TestRun } from '../models/index.js';
import { logger } from './logger.js';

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
  error?: {
    message: string;
    phase?: string;
  };
  startedAt: Date;
  completedAt: Date;
}

/**
 * Execute a single test prompt
 */
export async function executeTestPrompt(
  promptId: string,
  orchestratorId: string,
  timeout: number,
  expectedOutcome?: any
): Promise<TestExecutionResult> {
  const startedAt = new Date();
  
  try {
    // Load test prompt
    const prompt = await TestPrompt.findOne({ promptId });
    if (!prompt) {
      throw new Error(`TestPrompt not found: ${promptId}`);
    }
    
    // Execute orchestrator
    logger.info(`[TestRunner] Executing prompt: ${promptId}`, {
      query: prompt.query.substring(0, 100),
      orchestratorId,
    });
    
    const executionResult = await execute_orchestration({
      orchestratorId,
      userQuery: prompt.query,
      conversationHistory: [],
      stream: false,
      summaryFormat: 'detailed',
    });
    
    if (!executionResult.success || !executionResult.data?.executionId) {
      throw new Error(
        executionResult.error?.message || 'Execution failed'
      );
    }
    
    const executionId = executionResult.data.executionId;
    
    // Wait for execution to complete (poll status)
    const execution = await waitForExecution(executionId, timeout);
    
    if (!execution) {
      return {
        promptId,
        status: 'timeout',
        metrics: {
          latency: timeout,
        },
        actualOutcome: {
          success: false,
          executionCode: 'timeout',
        },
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
    
    // Determine status
    const success = execution.status === 'completed' && 
                    execution.executionCode === 'success';
    const status = success ? 'passed' : 
                   execution.status === 'failed' ? 'failed' : 'error';
    
    // Calculate metrics
    const latency = execution.completedAt
      ? execution.completedAt.getTime() - execution.startedAt.getTime()
      : timeout;
    
    const phaseLatencies = performanceMetrics?.execution.latency || {};
    
    const result: TestExecutionResult = {
      promptId,
      executionId: execution._id,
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
        executionCode: execution.executionCode || 'error',
        executionMessage: execution.executionMessage,
      },
      confidence: overallConfidence,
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
      error: {
        message: error.message,
      },
      startedAt,
      completedAt: new Date(),
    };
  }
}

/**
 * Wait for execution to complete
 */
async function waitForExecution(
  executionId: string,
  timeout: number
): Promise<any> {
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
  stats.lastExecutionId = result.executionId?.toString();
  
  await prompt.updateOne({ stats });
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
```

## Bulk Execution Tool

### `bulk_execute_prompts`

Execute multiple prompts directly without a test suite.

**Input Schema:**
```typescript
{
  promptIds: string[]; // Required: Array of TestPrompt IDs (min 1)
  orchestratorId: string; // Required: Orchestrator ID
  config?: {
    parallel?: boolean; // Default: false
    maxConcurrent?: number; // Default: 1
    timeout?: number; // Default: 300000 (5 minutes per test)
    continueOnError?: boolean; // Default: true
  };
}
```

**Output:**
```typescript
{
  success: true,
  data: {
    runId: string,
    status: 'completed',
    summary: {
      total: number,
      passed: number,
      failed: number,
      error: number,
      timeout: number,
      successRate: number,
      averageLatency: number,
      // ... other summary fields
    },
    results: TestExecutionResult[]
  }
}
```

**Implementation:**
```typescript
// In testExecutionTools.ts

export const bulk_execute_prompts = {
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
      const testCaseResults: ITestCaseResult[] = results.map((result, index) => ({
        testCaseId: `tc_${index + 1}`,
        promptId: result.promptId,
        executionId: result.executionId,
        status: result.status,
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
};
```

## Execution Modes

### Sequential Execution

- Execute one prompt at a time
- Simple and predictable
- Lower resource usage
- Slower overall execution

**Use when:**
- Limited resources
- Need deterministic execution order
- Debugging specific issues

### Parallel Execution

- Execute multiple prompts concurrently
- Faster overall execution
- Higher resource usage
- Requires concurrency control

**Use when:**
- Need fast execution
- Have sufficient resources
- Tests are independent

## Timeout Handling

Each test execution has a configurable timeout:

1. **Per-Test Timeout**: Maximum time for a single test execution
2. **Overall Timeout**: Maximum time for entire bulk execution (optional)
3. **Timeout Behavior**: Mark test as 'timeout' status, continue with next

## Error Recovery

Error handling strategies:

1. **Continue on Error**: Default behavior, continue with remaining tests
2. **Stop on Error**: Abort entire bulk execution on first error
3. **Error Logging**: Log all errors for later analysis
4. **Partial Results**: Return completed results even if some failed

## Progress Tracking

Real-time progress updates:

```typescript
// Progress callback
onProgress: (progress: ExecutionProgress) => void

// Progress structure
{
  total: number;
  completed: number;
  passed: number;
  failed: number;
  error: number;
  timeout: number;
  current?: string; // Current prompt being executed
}
```

## Implementation Files

- `src/utils/testRunner.ts` - Core execution engine
- `src/tools/testExecutionTools.ts` - Bulk execution tool
- `src/schemas/testExecutionSchemas.ts` - Zod schemas

## Example Usage

```typescript
// Bulk execute prompts sequentially
await bulk_execute_prompts({
  promptIds: ["prompt_1", "prompt_2", "prompt_3"],
  orchestratorId: "orchestrator_123",
  config: {
    parallel: false,
    timeout: 300000,
    continueOnError: true,
  },
});

// Bulk execute prompts in parallel
await bulk_execute_prompts({
  promptIds: ["prompt_1", "prompt_2", "prompt_3"],
  orchestratorId: "orchestrator_123",
  config: {
    parallel: true,
    maxConcurrent: 3,
    timeout: 300000,
    continueOnError: true,
  },
});
```

