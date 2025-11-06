# Integration & Metrics Blueprint

## Overview

Integration details for connecting the testing system with existing orchestrator systems including OrchestratorExecution, PerformanceMetrics, ConfidenceScore, and execution tools.

## Purpose

- Integrate test execution with existing orchestrator pipeline
- Leverage existing metrics collection systems
- Link test results to execution records
- Track confidence scores per test execution
- Maintain data consistency across models
- Enable comprehensive performance analysis

## Integration Points

### 1. OrchestratorExecution Integration

Test execution creates OrchestratorExecution records for each test case.

**Data Flow:**
```
TestPrompt/TestCase
    ↓
execute_orchestration()
    ↓
OrchestratorExecution (created)
    ↓
TestRun.result.executionId (linked)
```

**Implementation:**
```typescript
// In testRunner.ts

// Execute orchestrator
const executionResult = await execute_orchestration({
  orchestratorId,
  userQuery: prompt.query,
  conversationHistory: [],
  stream: false,
  summaryFormat: 'detailed',
});

// Extract execution ID
const executionId = executionResult.data?.executionId;

// Link to test result
testCaseResult.executionId = executionId;
```

**Key Relationships:**
- `TestRun.results[].executionId` → `OrchestratorExecution._id`
- `OrchestratorExecution.userQuery` ← `TestPrompt.query`
- `OrchestratorExecution.orchestratorId` = TestRun.orchestratorId

### 2. PerformanceMetrics Integration

Test execution automatically collects performance metrics for each execution.

**Data Flow:**
```
OrchestratorExecution (completed)
    ↓
collectMetrics(executionId)
    ↓
PerformanceMetrics (created/updated)
    ↓
TestRun.result.metrics (extracted)
```

**Implementation:**
```typescript
// In testRunner.ts

// Wait for execution to complete
const execution = await waitForExecution(executionId, timeout);

// Collect metrics
await collectMetrics(executionId);

// Fetch performance metrics
const performanceMetrics = await PerformanceMetrics.findOne({ executionId });

// Extract metrics for test result
testCaseResult.metrics = {
  latency: performanceMetrics.execution.latency.total,
  phaseLatencies: {
    thought: performanceMetrics.execution.latency.thought,
    plan: performanceMetrics.execution.latency.plan,
    execution: performanceMetrics.execution.latency.execution,
    summary: performanceMetrics.execution.latency.summary,
  },
  tokenUsage: performanceMetrics.resources.tokenUsage?.total,
  cost: performanceMetrics.resources.cost,
};
```

**Key Relationships:**
- `PerformanceMetrics.executionId` = `TestRun.results[].executionId`
- `TestRun.results[].metrics` extracted from `PerformanceMetrics`
- Metrics aggregated in `TestRun.summary`

### 3. ConfidenceScore Integration

Test execution tracks confidence scores from each phase.

**Data Flow:**
```
OrchestratorExecution (phases complete)
    ↓
ConfidenceScore (stored per phase)
    ↓
TestRun.result.confidence (overall extracted)
```

**Implementation:**
```typescript
// In testRunner.ts

// Fetch confidence scores
const confidenceScores = await ConfidenceScore.find({ executionId });

// Extract overall confidence
const overallConfidence = confidenceScores
  .find(c => c.phase === 'completed')?.scores.overall;

// Store in test result
testCaseResult.confidence = overallConfidence;

// Aggregate in summary
testRun.summary.averageConfidence = calculateAverage(
  testRun.results.map(r => r.confidence).filter(Boolean)
);
```

**Key Relationships:**
- `ConfidenceScore.executionId` = `TestRun.results[].executionId`
- `TestRun.results[].confidence` from `ConfidenceScore.scores.overall`
- `TestRun.summary.averageConfidence` aggregated from results

### 4. execute_orchestration Integration

Test execution uses the existing execute_orchestration tool.

**Integration:**
```typescript
// In testRunner.ts

import { orchestratorTools } from '../tools/orchestratorTools.js';

// Execute via existing tool
const executionResult = await orchestratorTools.execute_orchestration.handler({
  orchestratorId,
  userQuery: prompt.query,
  conversationHistory: [],
  stream: false, // Non-streaming for test execution
  summaryFormat: 'detailed',
});
```

**Parameters Used:**
- `orchestratorId`: From TestRun.orchestratorId
- `userQuery`: From TestPrompt.query or TestCase.query
- `conversationHistory`: Empty array (tests are isolated)
- `stream`: false (non-streaming for test execution)
- `summaryFormat`: 'detailed' (for comprehensive results)

### 5. collectMetrics Integration

Test execution uses the existing collectMetrics utility.

**Integration:**
```typescript
// In testRunner.ts

import { collectMetrics } from '../utils/metricsCollector.js';

// Collect metrics after execution completes
await collectMetrics(executionId);
```

**What It Does:**
- Calculates latency from OrchestratorExecution timestamps
- Extracts confidence scores from ConfidenceScore records
- Determines execution status (success/failure/timeout/error)
- Creates/updates PerformanceMetrics record

### 6. PerformanceBaseline Integration

Test comparison integrates with PerformanceBaseline model.

**Data Flow:**
```
TestRun (completed)
    ↓
create_baseline()
    ↓
PerformanceBaseline (created)
    ↓
check_regression()
    ↓
Comparison with baseline
```

**Implementation:**
```typescript
// In testComparison.ts

import { PerformanceBaseline } from '../models/index.js';

// Create baseline from test run
await PerformanceBaseline.create({
  orchestratorId: testRun.orchestratorId,
  name: label,
  description,
  baselineType: 'test_run',
  baselineData: {
    runId: testRun.runId,
    suiteId: testRun.suiteId,
    summary: testRun.summary,
  },
  metrics: {
    successRate: testRun.summary.successRate,
    averageLatency: testRun.summary.averageLatency,
    averageConfidence: testRun.summary.averageConfidence,
  },
});
```

**Key Relationships:**
- `PerformanceBaseline.baselineData.runId` = `TestRun.runId`
- `PerformanceBaseline.metrics` from `TestRun.summary`
- `TestRun.baseline.baselineRunId` → `PerformanceBaseline._id`

## Cross-Model Relationships

### Complete Data Model Graph

```
TestPrompt
  ├──→ TestSuite.testCases[].promptId
  └──→ TestRun.results[].promptId

TestSuite
  └──→ TestRun.suiteId

TestRun
  ├──→ Orchestrator._id (orchestratorId)
  ├──→ TestSuite.suiteId (optional)
  └──→ TestRun.results[]
      ├──→ OrchestratorExecution._id (executionId)
      ├──→ TestPrompt.promptId
      └──→ Metrics extracted from:
          ├──→ PerformanceMetrics.executionId
          └──→ ConfidenceScore.executionId

OrchestratorExecution
  ├──→ Orchestrator._id (orchestratorId)
  ├──→ PerformanceMetrics.executionId
  └──→ ConfidenceScore.executionId

PerformanceMetrics
  └──→ OrchestratorExecution._id (executionId)

ConfidenceScore
  └──→ OrchestratorExecution._id (executionId)

PerformanceBaseline
  ├──→ Orchestrator._id (orchestratorId)
  └──→ TestRun.runId (in baselineData)
```

## Data Consistency

### Maintaining Consistency

1. **Execution Creation**: Always create OrchestratorExecution before test execution
2. **Metrics Collection**: Always call collectMetrics after execution completes
3. **Result Linking**: Always link TestRun.results[].executionId to OrchestratorExecution
4. **Stats Updates**: Update TestPrompt.stats after each execution
5. **Summary Calculation**: Recalculate TestRun.summary after all results collected

### Error Handling

```typescript
// Ensure data consistency even on errors
try {
  const executionResult = await execute_orchestration(...);
  const executionId = executionResult.data?.executionId;
  
  // Always create result, even if execution fails
  const result = {
    promptId,
    executionId,
    status: executionResult.success ? 'passed' : 'failed',
    // ... other fields
  };
  
  // Store result in TestRun
  await testRun.updateOne({
    $push: { results: result }
  });
  
} catch (error) {
  // Create error result
  const errorResult = {
    promptId,
    status: 'error',
    error: { message: error.message },
    // ... other fields
  };
  
  // Store error result
  await testRun.updateOne({
    $push: { results: errorResult }
  });
}
```

## Metrics Aggregation

### Summary Calculation

Aggregate metrics from individual test results:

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

### TestPrompt Statistics Update

Update TestPrompt statistics after each execution:

```typescript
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
```

## Query Patterns

### Common Queries

```typescript
// Get all test runs for an orchestrator
const runs = await TestRun.find({
  orchestratorId: orchestratorId,
  status: 'completed',
}).sort({ startedAt: -1 });

// Get test run with execution details
const run = await TestRun.findOne({ runId })
  .populate('results.executionId'); // Populate OrchestratorExecution

// Get performance metrics for a test run
const executionIds = run.results
  .map(r => r.executionId)
  .filter(Boolean);
const metrics = await PerformanceMetrics.find({
  executionId: { $in: executionIds },
});

// Get confidence scores for a test run
const confidenceScores = await ConfidenceScore.find({
  executionId: { $in: executionIds },
});

// Get all prompts used in a suite
const suite = await TestSuite.findOne({ suiteId });
const promptIds = suite.testCases.map(tc => tc.promptId);
const prompts = await TestPrompt.find({
  promptId: { $in: promptIds },
});
```

## Implementation Checklist

- [x] Integrate with execute_orchestration tool
- [x] Integrate with collectMetrics utility
- [x] Link TestRun results to OrchestratorExecution
- [x] Extract metrics from PerformanceMetrics
- [x] Extract confidence from ConfidenceScore
- [x] Update TestPrompt statistics
- [x] Calculate TestRun summary
- [x] Integrate with PerformanceBaseline
- [x] Maintain data consistency
- [x] Handle errors gracefully

## Example Integration Flow

```typescript
// Complete test execution flow with all integrations

// 1. Load test prompt
const prompt = await TestPrompt.findOne({ promptId });

// 2. Execute orchestrator (creates OrchestratorExecution)
const executionResult = await execute_orchestration({
  orchestratorId,
  userQuery: prompt.query,
  conversationHistory: [],
  stream: false,
  summaryFormat: 'detailed',
});

const executionId = executionResult.data?.executionId;

// 3. Wait for completion
const execution = await waitForExecution(executionId, timeout);

// 4. Collect metrics (creates PerformanceMetrics)
await collectMetrics(executionId);

// 5. Fetch metrics and confidence
const performanceMetrics = await PerformanceMetrics.findOne({ executionId });
const confidenceScores = await ConfidenceScore.find({ executionId });

// 6. Create test result
const testResult = {
  promptId: prompt.promptId,
  executionId,
  status: determineStatus(execution),
  metrics: extractMetrics(performanceMetrics),
  confidence: extractConfidence(confidenceScores),
  // ... other fields
};

// 7. Update TestRun
await testRun.updateOne({
  $push: { results: testResult },
});

// 8. Update TestPrompt stats
await updatePromptStats(prompt.promptId, testResult);

// 9. Recalculate summary
const summary = calculateSummary(testRun.results);
await testRun.updateOne({ summary });
```

## Summary

The testing system fully integrates with existing orchestrator infrastructure:

1. **Execution**: Uses execute_orchestration for actual execution
2. **Metrics**: Leverages collectMetrics and PerformanceMetrics
3. **Confidence**: Tracks via ConfidenceScore model
4. **Baselines**: Integrates with PerformanceBaseline
5. **Consistency**: Maintains data consistency across all models
6. **Analysis**: Enables comprehensive performance analysis

All integrations maintain backward compatibility and leverage existing systems without duplication.

