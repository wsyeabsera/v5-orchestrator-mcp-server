# Test Comparison & Baseline Blueprint

## Overview

Test run comparison utilities for comparing test runs, establishing baselines, detecting regressions, and calculating performance deltas. Integrates with PerformanceBaseline model for baseline management.

## Purpose

- Compare test runs to identify improvements or regressions
- Establish baselines for performance tracking
- Detect regressions automatically
- Calculate performance deltas (success rate, latency, confidence)
- Track performance trends over time
- Support A/B testing scenarios

## Comparison Utilities

### Test Run Comparison

Compare two test runs to identify differences in performance.

```typescript
// src/utils/testComparison.ts

import { TestRun, PerformanceBaseline } from '../models/index.js';
import { logger } from './logger.js';

export interface ComparisonResult {
  runId1: string;
  runId2: string;
  comparison: {
    successRate: {
      run1: number;
      run2: number;
      delta: number; // Percentage point change
      improvement: boolean;
    };
    averageLatency: {
      run1: number;
      run2: number;
      delta: number; // Milliseconds change
      improvement: boolean; // Lower is better
      percentChange: number; // Percentage change
    };
    averageConfidence: {
      run1: number;
      run2: number;
      delta: number;
      improvement: boolean; // Higher is better
      percentChange: number;
    };
    testCaseResults: Array<{
      testCaseId: string;
      promptId: string;
      run1: {
        status: string;
        latency: number;
        confidence?: number;
      };
      run2: {
        status: string;
        latency: number;
        confidence?: number;
      };
      statusChange: 'improved' | 'degraded' | 'unchanged';
      latencyDelta: number;
      confidenceDelta?: number;
    }>;
  };
  overall: {
    improved: boolean;
    regressed: boolean;
    unchanged: boolean;
    improvementScore: number; // -100 to 100, positive = improvement
  };
}

/**
 * Compare two test runs
 */
export async function compareTestRuns(
  runId1: string,
  runId2: string
): Promise<ComparisonResult> {
  const run1 = await TestRun.findOne({ runId: runId1 });
  const run2 = await TestRun.findOne({ runId: runId2 });
  
  if (!run1 || !run2) {
    throw new Error('One or both test runs not found');
  }
  
  // Compare summaries
  const successRateDelta = run2.summary.successRate - run1.summary.successRate;
  const latencyDelta = run2.summary.averageLatency - run1.summary.averageLatency;
  const latencyPercentChange = run1.summary.averageLatency > 0
    ? (latencyDelta / run1.summary.averageLatency) * 100
    : 0;
  const confidenceDelta = run2.summary.averageConfidence - run1.summary.averageConfidence;
  const confidencePercentChange = run1.summary.averageConfidence > 0
    ? (confidenceDelta / run1.summary.averageConfidence) * 100
    : 0;
  
  // Compare individual test cases
  const testCaseResults: ComparisonResult['comparison']['testCaseResults'] = [];
  
  // Create maps for quick lookup
  const run1Results = new Map(
    run1.results.map(r => [r.promptId, r])
  );
  const run2Results = new Map(
    run2.results.map(r => [r.promptId, r])
  );
  
  // Compare matching test cases
  const allPromptIds = new Set([
    ...run1.results.map(r => r.promptId),
    ...run2.results.map(r => r.promptId),
  ]);
  
  for (const promptId of allPromptIds) {
    const result1 = run1Results.get(promptId);
    const result2 = run2Results.get(promptId);
    
    if (!result1 || !result2) {
      // Test case only in one run, skip
      continue;
    }
    
    const statusChange = determineStatusChange(result1.status, result2.status);
    const latencyDelta = result2.metrics.latency - result1.metrics.latency;
    const confidenceDelta = (result2.confidence || 0) - (result1.confidence || 0);
    
    testCaseResults.push({
      testCaseId: result1.testCaseId,
      promptId,
      run1: {
        status: result1.status,
        latency: result1.metrics.latency,
        confidence: result1.confidence,
      },
      run2: {
        status: result2.status,
        latency: result2.metrics.latency,
        confidence: result2.confidence,
      },
      statusChange,
      latencyDelta,
      confidenceDelta: result1.confidence && result2.confidence ? confidenceDelta : undefined,
    });
  }
  
  // Calculate overall improvement score
  const improvementScore = calculateImprovementScore({
    successRateDelta,
    latencyPercentChange,
    confidencePercentChange,
  });
  
  const result: ComparisonResult = {
    runId1,
    runId2,
    comparison: {
      successRate: {
        run1: run1.summary.successRate,
        run2: run2.summary.successRate,
        delta: successRateDelta,
        improvement: successRateDelta > 0,
      },
      averageLatency: {
        run1: run1.summary.averageLatency,
        run2: run2.summary.averageLatency,
        delta: latencyDelta,
        improvement: latencyDelta < 0, // Lower is better
        percentChange: latencyPercentChange,
      },
      averageConfidence: {
        run1: run1.summary.averageConfidence,
        run2: run2.summary.averageConfidence,
        delta: confidenceDelta,
        improvement: confidenceDelta > 0, // Higher is better
        percentChange: confidencePercentChange,
      },
      testCaseResults,
    },
    overall: {
      improved: improvementScore > 10, // Threshold for "improved"
      regressed: improvementScore < -10, // Threshold for "regressed"
      unchanged: Math.abs(improvementScore) <= 10,
      improvementScore,
    },
  };
  
  return result;
}

function determineStatusChange(
  status1: string,
  status2: string
): 'improved' | 'degraded' | 'unchanged' {
  if (status1 === status2) {
    return 'unchanged';
  }
  
  const statusRank = {
    'passed': 3,
    'failed': 2,
    'timeout': 1,
    'error': 0,
  };
  
  const rank1 = statusRank[status1 as keyof typeof statusRank] || 0;
  const rank2 = statusRank[status2 as keyof typeof statusRank] || 0;
  
  return rank2 > rank1 ? 'improved' : 'degraded';
}

function calculateImprovementScore(deltas: {
  successRateDelta: number;
  latencyPercentChange: number;
  confidencePercentChange: number;
}): number {
  // Weighted scoring
  const successRateWeight = 0.5;
  const latencyWeight = 0.3;
  const confidenceWeight = 0.2;
  
  // Normalize deltas to -100 to 100 scale
  const successRateScore = Math.min(100, Math.max(-100, deltas.successRateDelta * 2));
  const latencyScore = Math.min(100, Math.max(-100, -deltas.latencyPercentChange)); // Negative because lower is better
  const confidenceScore = Math.min(100, Math.max(-100, deltas.confidencePercentChange));
  
  const totalScore =
    successRateScore * successRateWeight +
    latencyScore * latencyWeight +
    confidenceScore * confidenceWeight;
  
  return Math.round(totalScore);
}
```

## Baseline Management

### Create Baseline

Mark a test run as a baseline for future comparisons.

```typescript
/**
 * Create a baseline from a test run
 */
export async function createBaseline(
  runId: string,
  label: string,
  description?: string
): Promise<void> {
  const testRun = await TestRun.findOne({ runId });
  if (!testRun) {
    throw new Error(`TestRun not found: ${runId}`);
  }
  
  // Create PerformanceBaseline record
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
    createdAt: new Date(),
  });
  
  logger.info(`[TestComparison] Created baseline from test run`, {
    runId,
    label,
  });
}
```

### Check Regression

Compare a test run against a baseline to detect regressions.

```typescript
/**
 * Check if a test run regressed compared to baseline
 */
export async function checkRegression(
  runId: string,
  baselineId: string
): Promise<{
  regressed: boolean;
  improved: boolean;
  unchanged: boolean;
  comparison: ComparisonResult;
  regressionDetails: {
    successRateRegressed: boolean;
    latencyRegressed: boolean;
    confidenceRegressed: boolean;
    severity: 'low' | 'medium' | 'high';
  };
}> {
  const baseline = await PerformanceBaseline.findById(baselineId);
  if (!baseline) {
    throw new Error(`Baseline not found: ${baselineId}`);
  }
  
  const baselineRunId = baseline.baselineData?.runId;
  if (!baselineRunId) {
    throw new Error('Baseline does not reference a test run');
  }
  
  // Compare current run with baseline run
  const comparison = await compareTestRuns(baselineRunId, runId);
  
  // Determine regression
  const regressed = comparison.overall.regressed;
  const improved = comparison.overall.improved;
  const unchanged = comparison.overall.unchanged;
  
  // Detailed regression analysis
  const successRateRegressed = comparison.comparison.successRate.delta < -5; // 5% threshold
  const latencyRegressed = comparison.comparison.averageLatency.percentChange > 20; // 20% slower
  const confidenceRegressed = comparison.comparison.averageConfidence.delta < -10; // 10 point drop
  
  // Determine severity
  let severity: 'low' | 'medium' | 'high' = 'low';
  if (successRateRegressed && latencyRegressed) {
    severity = 'high';
  } else if (successRateRegressed || latencyRegressed) {
    severity = 'medium';
  }
  
  // Update TestRun with baseline comparison
  const testRun = await TestRun.findOne({ runId });
  if (testRun) {
    await testRun.updateOne({
      baseline: {
        baselineRunId: baseline._id,
        improvement: improved ? comparison.overall.improvementScore : 0,
        regression: regressed,
        delta: {
          successRate: comparison.comparison.successRate.delta,
          averageLatency: comparison.comparison.averageLatency.delta,
          averageConfidence: comparison.comparison.averageConfidence.delta,
        },
      },
    });
  }
  
  return {
    regressed,
    improved,
    unchanged,
    comparison,
    regressionDetails: {
      successRateRegressed,
      latencyRegressed,
      confidenceRegressed,
      severity,
    },
  };
}
```

## Tools to Create

### `compare_test_runs`

Compare two test runs and return detailed comparison.

**Input Schema:**
```typescript
{
  runId1: string; // Required: First test run ID
  runId2: string; // Required: Second test run ID
}
```

**Output:**
```typescript
{
  success: true,
  data: ComparisonResult
}
```

### `create_baseline`

Mark a test run as a baseline for future comparisons.

**Input Schema:**
```typescript
{
  runId: string; // Required: Test run ID to use as baseline
  label: string; // Required: Baseline label/name
  description?: string; // Optional: Baseline description
}
```

**Output:**
```typescript
{
  success: true,
  data: {
    baselineId: string,
    runId: string,
    label: string,
    message: "Baseline created successfully"
  }
}
```

### `check_regression`

Check if a test run regressed compared to a baseline.

**Input Schema:**
```typescript
{
  runId: string; // Required: Test run ID to check
  baselineId: string; // Required: Baseline ID to compare against
}
```

**Output:**
```typescript
{
  success: true,
  data: {
    regressed: boolean,
    improved: boolean,
    unchanged: boolean,
    comparison: ComparisonResult,
    regressionDetails: {
      successRateRegressed: boolean,
      latencyRegressed: boolean,
      confidenceRegressed: boolean,
      severity: 'low' | 'medium' | 'high'
    }
  }
}
```

## Integration with PerformanceBaseline

The comparison system integrates with the existing PerformanceBaseline model:

1. **Baseline Creation**: Create PerformanceBaseline records from test runs
2. **Baseline Storage**: Store baseline metrics and summary data
3. **Baseline Comparison**: Compare test runs against stored baselines
4. **Baseline Updates**: Update baselines when better performance is achieved

## Regression Detection Thresholds

Configurable thresholds for regression detection:

- **Success Rate**: 5% drop = regression
- **Latency**: 20% increase = regression
- **Confidence**: 10 point drop = regression
- **Overall**: Improvement score < -10 = regression

## Implementation Files

- `src/utils/testComparison.ts` - Comparison utilities
- `src/tools/testExecutionTools.ts` - Comparison tools
- `src/schemas/testExecutionSchemas.ts` - Zod schemas

## Example Usage

```typescript
// Compare two test runs
await compare_test_runs({
  runId1: "run_123",
  runId2: "run_456",
});

// Create a baseline
await create_baseline({
  runId: "run_123",
  label: "v1.0 Baseline",
  description: "Baseline for version 1.0 release",
});

// Check for regression
await check_regression({
  runId: "run_789",
  baselineId: "baseline_123",
});
```

