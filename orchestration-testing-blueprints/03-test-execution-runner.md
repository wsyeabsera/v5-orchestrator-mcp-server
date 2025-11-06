# Test Execution Runner Blueprint

## Overview

TestRun model and execution system for running test suites and individual prompts, storing results with full metrics, and linking to OrchestratorExecution records.

## Purpose

- Execute test suites and individual prompts against orchestrators
- Store execution results with comprehensive metrics
- Link test results to OrchestratorExecution records
- Compare actual outcomes with expected outcomes
- Track execution status and progress
- Generate execution summaries

## Data Model

### TestRun Model

```typescript
import mongoose, { Schema, Document, Types } from 'mongoose';

export interface ITestCaseResult {
  testCaseId: string; // Reference to TestSuite test case ID
  promptId: string; // Reference to TestPrompt
  executionId?: Types.ObjectId; // Link to OrchestratorExecution
  
  status: 'passed' | 'failed' | 'error' | 'timeout';
  confidence?: number; // Overall confidence score from execution
  
  metrics: {
    latency: number; // Total execution time in ms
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
    executionCode: string; // 'success', 'failure', 'error', 'timeout'
    executionMessage?: string;
    results?: any; // Actual execution results
  };
  
  comparison?: {
    matchesExpected: boolean;
    differences?: any; // What differed from expected
    phaseDifferences?: {
      thought?: string;
      plan?: string;
      execution?: string;
      summary?: string;
    };
  };
  
  error?: {
    message: string;
    stack?: string;
    phase?: string; // Which phase failed
  };
  
  startedAt: Date;
  completedAt?: Date;
}

export interface ITestRun extends Document {
  runId: string; // Unique identifier
  suiteId?: string; // Reference to TestSuite (if suite execution)
  suiteVersion?: string; // Suite version at time of execution
  orchestratorId: Types.ObjectId; // Reference to Orchestrator
  
  // Execution configuration
  config?: {
    parallel?: boolean;
    maxConcurrent?: number;
    timeout?: number;
    continueOnError?: boolean;
  };
  
  startedAt: Date;
  completedAt?: Date;
  status: 'running' | 'completed' | 'failed' | 'cancelled';
  
  results: ITestCaseResult[]; // Array of test case results
  
  summary: {
    total: number;
    passed: number;
    failed: number;
    error: number;
    timeout: number;
    successRate: number; // Percentage
    averageConfidence: number;
    averageLatency: number;
    totalLatency: number;
    minLatency: number;
    maxLatency: number;
  };
  
  baseline?: {
    baselineRunId: Types.ObjectId; // Compare against this run
    improvement: number; // Percentage improvement
    regression: boolean; // Did performance get worse?
    delta?: {
      successRate: number;
      averageLatency: number;
      averageConfidence: number;
    };
  };
  
  createdAt: Date;
  updatedAt: Date;
}

const TestCaseResultSchema = new Schema<ITestCaseResult>(
  {
    testCaseId: {
      type: String,
      required: true,
    },
    promptId: {
      type: String,
      required: true,
      index: true,
    },
    executionId: {
      type: Schema.Types.ObjectId,
      ref: 'OrchestratorExecution',
      index: true,
    },
    status: {
      type: String,
      enum: ['passed', 'failed', 'error', 'timeout'],
      required: true,
    },
    confidence: Number,
    metrics: {
      latency: { type: Number, required: true },
      phaseLatencies: {
        thought: Number,
        plan: Number,
        execution: Number,
        summary: Number,
      },
      tokenUsage: Number,
      cost: Number,
    },
    actualOutcome: {
      success: { type: Boolean, required: true },
      executionCode: { type: String, required: true },
      executionMessage: String,
      results: Schema.Types.Mixed,
    },
    comparison: {
      matchesExpected: Boolean,
      differences: Schema.Types.Mixed,
      phaseDifferences: {
        thought: String,
        plan: String,
        execution: String,
        summary: String,
      },
    },
    error: {
      message: String,
      stack: String,
      phase: String,
    },
    startedAt: { type: Date, required: true },
    completedAt: Date,
  },
  { _id: false }
);

const TestRunSchema = new Schema<ITestRun>(
  {
    runId: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    suiteId: {
      type: String,
      index: true,
    },
    suiteVersion: String,
    orchestratorId: {
      type: Schema.Types.ObjectId,
      ref: 'Orchestrator',
      required: true,
      index: true,
    },
    config: {
      parallel: Boolean,
      maxConcurrent: Number,
      timeout: Number,
      continueOnError: Boolean,
    },
    startedAt: {
      type: Date,
      required: true,
      default: Date.now,
      index: true,
    },
    completedAt: Date,
    status: {
      type: String,
      enum: ['running', 'completed', 'failed', 'cancelled'],
      default: 'running',
      index: true,
    },
    results: {
      type: [TestCaseResultSchema],
      default: [],
    },
    summary: {
      total: { type: Number, default: 0 },
      passed: { type: Number, default: 0 },
      failed: { type: Number, default: 0 },
      error: { type: Number, default: 0 },
      timeout: { type: Number, default: 0 },
      successRate: { type: Number, default: 0 },
      averageConfidence: { type: Number, default: 0 },
      averageLatency: { type: Number, default: 0 },
      totalLatency: { type: Number, default: 0 },
      minLatency: { type: Number, default: 0 },
      maxLatency: { type: Number, default: 0 },
    },
    baseline: {
      baselineRunId: { type: Schema.Types.ObjectId, ref: 'TestRun' },
      improvement: Number,
      regression: Boolean,
      delta: {
        successRate: Number,
        averageLatency: Number,
        averageConfidence: Number,
      },
    },
  },
  {
    timestamps: true,
  }
);

// Indexes
TestRunSchema.index({ orchestratorId: 1, status: 1 });
TestRunSchema.index({ suiteId: 1, startedAt: -1 });
TestRunSchema.index({ startedAt: -1 });

export const TestRun = mongoose.model<ITestRun>('TestRun', TestRunSchema);
```

## Execution Flow

### Suite Execution Flow

1. **Create TestRun**: Initialize TestRun record with suiteId and orchestratorId
2. **Load TestSuite**: Fetch TestSuite and all test cases
3. **For Each Test Case**:
   - Load TestPrompt (if needed for query)
   - Call `execute_orchestration` with query
   - Wait for execution to complete
   - Collect metrics via `collectMetrics`
   - Compare actual vs expected outcome
   - Store result in TestRun.results
4. **Calculate Summary**: Aggregate results into summary statistics
5. **Update TestRun**: Mark as completed with summary

### Single Prompt Execution Flow

1. **Create TestRun**: Initialize TestRun record (no suiteId)
2. **Load TestPrompt**: Fetch prompt by promptId
3. **Execute**: Call `execute_orchestration` with query
4. **Collect Metrics**: Gather metrics and confidence scores
5. **Compare**: Compare with expected outcome
6. **Store Result**: Create single TestCaseResult
7. **Update TestRun**: Mark as completed

## Tools to Create

### `run_test_suite`

Execute a test suite against an orchestrator.

**Input Schema:**
```typescript
{
  suiteId: string; // Required: TestSuite ID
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
    suiteId: string,
    status: 'running' | 'completed',
    summary: {
      total: number,
      passed: number,
      failed: number,
      // ... summary fields
    },
    results: ITestCaseResult[]
  }
}
```

**Implementation Notes:**
- Create TestRun record with status 'running'
- Load TestSuite and validate orchestratorId
- Execute test cases (parallel or sequential based on config)
- For each execution:
  - Call `execute_orchestration` with test case query
  - Wait for completion or timeout
  - Call `collectMetrics` to gather performance data
  - Extract confidence scores from ConfidenceScore model
  - Compare actual vs expected outcome
  - Create TestCaseResult
- Calculate summary statistics
- Update TestRun status to 'completed'
- Update TestPrompt stats for each executed prompt

### `run_test_prompt`

Execute a single test prompt against an orchestrator.

**Input Schema:**
```typescript
{
  promptId: string; // Required: TestPrompt ID
  orchestratorId: string; // Required: Orchestrator ID
  timeout?: number; // Default: 300000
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
      total: 1,
      passed: 1, // or 0
      // ... summary fields
    },
    results: [ITestCaseResult]
  }
}
```

**Implementation Notes:**
- Create TestRun record (no suiteId)
- Load TestPrompt by promptId
- Execute via `execute_orchestration`
- Collect metrics and compare outcomes
- Store single result
- Update TestPrompt stats

### `get_test_run`

Retrieve a test run by runId.

**Input Schema:**
```typescript
{
  runId: string; // Required
}
```

**Output:**
```typescript
{
  success: true,
  data: ITestRun
}
```

### `list_test_runs`

List test runs with optional filters.

**Input Schema:**
```typescript
{
  suiteId?: string; // Filter by suite
  orchestratorId?: string; // Filter by orchestrator
  status?: 'running' | 'completed' | 'failed' | 'cancelled';
  startDate?: string; // ISO date string
  endDate?: string; // ISO date string
  limit?: number; // Default: 50
  skip?: number; // Default: 0
  sortBy?: 'startedAt' | 'successRate' | 'averageLatency'; // Default: 'startedAt'
  sortOrder?: 'asc' | 'desc'; // Default: 'desc'
}
```

**Output:**
```typescript
{
  success: true,
  data: {
    runs: ITestRun[],
    total: number,
    limit: number,
    skip: number,
    hasMore: boolean
  }
}
```

## Integration with execute_orchestration

Test execution uses `execute_orchestration` tool:

```typescript
// Execute a test case
const executionResult = await execute_orchestration({
  orchestratorId: testRun.orchestratorId.toString(),
  userQuery: testCase.query,
  conversationHistory: [],
  stream: false, // Non-streaming for test execution
  summaryFormat: 'detailed',
});

// Extract execution ID from result
const executionId = executionResult.data?.executionId;

// Wait for completion (poll OrchestratorExecution status)
// Then collect metrics
await collectMetrics(executionId);
```

## Integration with collectMetrics

After execution completes:

```typescript
// Collect performance metrics
const metricsCollected = await collectMetrics(executionId);

// Fetch PerformanceMetrics record
const performanceMetrics = await PerformanceMetrics.findOne({ executionId });

// Extract metrics for TestCaseResult
const testCaseResult = {
  metrics: {
    latency: performanceMetrics.execution.latency.total,
    phaseLatencies: {
      thought: performanceMetrics.execution.latency.thought,
      plan: performanceMetrics.execution.latency.plan,
      execution: performanceMetrics.execution.latency.execution,
      summary: performanceMetrics.execution.latency.summary,
    },
    tokenUsage: performanceMetrics.resources.tokenUsage?.total,
    cost: performanceMetrics.resources.cost,
  },
  // ... other fields
};
```

## Outcome Comparison

Compare actual outcome with expected:

```typescript
function compareOutcomes(
  actual: {
    success: boolean;
    executionCode: string;
    phases: string[];
  },
  expected: {
    success: boolean;
    expectedPhases?: string[];
    maxDuration?: number;
  }
): {
  matchesExpected: boolean;
  differences: any;
} {
  const differences: any = {};
  
  // Check success status
  if (actual.success !== expected.success) {
    differences.success = {
      expected: expected.success,
      actual: actual.success,
    };
  }
  
  // Check phases
  if (expected.expectedPhases) {
    const missingPhases = expected.expectedPhases.filter(
      phase => !actual.phases.includes(phase)
    );
    if (missingPhases.length > 0) {
      differences.missingPhases = missingPhases;
    }
  }
  
  // Check duration
  if (expected.maxDuration && actual.latency > expected.maxDuration) {
    differences.duration = {
      expected: expected.maxDuration,
      actual: actual.latency,
      exceeded: true,
    };
  }
  
  return {
    matchesExpected: Object.keys(differences).length === 0,
    differences,
  };
}
```

## Summary Calculation

Calculate summary statistics from results:

```typescript
function calculateSummary(results: ITestCaseResult[]): ITestRun['summary'] {
  const total = results.length;
  const passed = results.filter(r => r.status === 'passed').length;
  const failed = results.filter(r => r.status === 'failed').length;
  const error = results.filter(r => r.status === 'error').length;
  const timeout = results.filter(r => r.status === 'timeout').length;
  
  const latencies = results.map(r => r.metrics.latency);
  const confidences = results
    .filter(r => r.confidence !== undefined)
    .map(r => r.confidence!);
  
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
```

## Implementation Files

- `src/models/TestRun.ts` - Model definition
- `src/tools/testExecutionTools.ts` - Tool implementations
- `src/schemas/testExecutionSchemas.ts` - Zod schemas for validation
- `src/utils/testRunner.ts` - Execution engine (see 04-bulk-execution-engine.md)

## Example Usage

```typescript
// Run a test suite
await run_test_suite({
  suiteId: "suite_123",
  orchestratorId: "orchestrator_456",
  config: {
    parallel: true,
    maxConcurrent: 3,
    timeout: 300000,
    continueOnError: true,
  },
});

// Run a single prompt
await run_test_prompt({
  promptId: "prompt_789",
  orchestratorId: "orchestrator_456",
  timeout: 60000,
});

// List test runs
await list_test_runs({
  suiteId: "suite_123",
  status: "completed",
  limit: 20,
});
```

