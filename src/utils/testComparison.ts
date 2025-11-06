import { TestRun, PerformanceBaseline } from '../models/index.js';
import { Types } from 'mongoose';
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
    metrics: {
      averageSuccessRate: testRun.summary.successRate,
      averageLatency: testRun.summary.averageLatency,
      averageConfidence: testRun.summary.averageConfidence,
      averageQuality: 0, // Not available from test run
    },
    sampleSize: testRun.summary.total,
    dateRange: {
      start: testRun.startedAt,
      end: testRun.completedAt || testRun.startedAt,
    },
  });
  
  logger.info(`[TestComparison] Created baseline from test run`, {
    runId,
    label,
  });
}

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
  
  // Find the test run that was used to create this baseline
  // We'll search for a test run with matching metrics and orchestrator
  const baselineRun = await TestRun.findOne({
    orchestratorId: baseline.orchestratorId,
    'summary.successRate': baseline.metrics.averageSuccessRate,
    'summary.averageLatency': baseline.metrics.averageLatency,
  }).sort({ createdAt: -1 });
  
  if (!baselineRun) {
    throw new Error('Could not find test run associated with baseline');
  }
  
  const baselineRunId = baselineRun.runId;
  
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
        baselineRunId: baseline._id as Types.ObjectId,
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

