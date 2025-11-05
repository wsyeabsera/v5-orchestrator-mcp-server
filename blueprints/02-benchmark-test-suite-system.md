# Benchmark Test Suite System Blueprint

## Overview

General-purpose benchmark test suite system for bulk testing orchestrator executions. Allows creating test suites, running them in bulk, storing results, and comparing performance over time.

## Requirements

- Test suite management (create, update, delete test suites)
- Test case management (individual queries with optional expected outcomes)
- Bulk execution of test suites
- Result storage and comparison
- Baseline establishment and regression detection

## Data Model

### TestSuite Model

```typescript
interface TestSuite {
  name: string;
  description?: string;
  category?: string; // e.g., "general", "facility-ops", "inspection"
  version: string; // Track suite versions
  
  testCases: TestCase[];
  
  createdAt: Date;
  updatedAt: Date;
}

interface TestCase {
  id: string; // Unique within suite
  query: string; // User query to test
  expectedOutcome?: {
    success: boolean;
    expectedResults?: any; // Optional expected results structure
    expectedPhases?: string[]; // Expected phases to complete
  };
  metadata?: {
    tags: string[];
    difficulty: 'easy' | 'medium' | 'hard';
    category: string;
  };
}
```

### TestRun Model

```typescript
interface TestRun {
  suiteId: ObjectId; // Reference to TestSuite
  suiteVersion: string;
  orchestratorId: ObjectId;
  
  startedAt: Date;
  completedAt?: Date;
  status: 'running' | 'completed' | 'failed' | 'cancelled';
  
  results: TestCaseResult[];
  
  summary: {
    total: number;
    passed: number;
    failed: number;
    successRate: number;
    averageConfidence: number;
    averageLatency: number;
  };
  
  baseline?: {
    baselineRunId: ObjectId; // Compare against this run
    improvement: number; // Percentage improvement
    regression: boolean; // Did performance get worse?
  };
}

interface TestCaseResult {
  testCaseId: string;
  executionId: ObjectId; // Link to OrchestratorExecution
  
  status: 'passed' | 'failed' | 'error' | 'timeout';
  confidence: number; // Overall confidence score
  
  metrics: {
    latency: number; // Total execution time
    phaseLatencies: {
      thought: number;
      plan: number;
      execution: number;
      summary: number;
    };
    tokenUsage?: number;
    cost?: number;
  };
  
  actualOutcome: {
    success: boolean;
    results: any; // Actual results
    executionCode: string;
  };
  
  comparison?: {
    matchesExpected: boolean;
    differences?: any; // What differed from expected
  };
  
  error?: any;
}
```

## Tools to Create

### Test Suite Management

#### `create_test_suite`
- Create a new test suite
- Input: name, description, category, testCases
- Output: created test suite

#### `get_test_suite`
- Retrieve a test suite by ID
- Input: suiteId
- Output: test suite with all test cases

#### `update_test_suite`
- Update test suite (add/remove test cases, modify metadata)
- Input: suiteId, updates
- Output: updated test suite

#### `list_test_suites`
- List all test suites with filters
- Input: category, tags, filters
- Output: list of test suites

#### `delete_test_suite`
- Delete a test suite
- Input: suiteId
- Output: confirmation

### Test Execution

#### `run_test_suite`
- Execute a test suite against an orchestrator
- Input: suiteId, orchestratorId, options (parallel, timeout, etc.)
- Output: TestRun with all results

#### `run_test_case`
- Execute a single test case
- Input: testCase, orchestratorId
- Output: TestCaseResult

#### `compare_test_runs`
- Compare two test runs (e.g., before/after changes)
- Input: runId1, runId2
- Output: comparison metrics and differences

### Baseline Management

#### `create_baseline`
- Mark a test run as a baseline for comparison
- Input: runId, label
- Output: baseline created

#### `check_regression`
- Check if a test run regressed compared to baseline
- Input: runId, baselineRunId
- Output: regression analysis (regressed, improved, unchanged)

## Implementation Files

- `src/models/TestSuite.ts` - Test suite and test case models
- `src/models/TestRun.ts` - Test run and result models
- `src/tools/testSuiteTools.ts` - Test suite management tools
- `src/tools/testExecutionTools.ts` - Test execution tools
- `src/utils/testRunner.ts` - Bulk test execution engine
- `src/utils/testComparison.ts` - Test run comparison utilities

## Execution Flow

1. User creates test suite with test cases
2. User runs test suite: `run_test_suite(suiteId, orchestratorId)`
3. System executes each test case via `execute_orchestration`
4. System collects results, metrics, and confidence scores
5. System compares results to expected outcomes (if provided)
6. System stores TestRun with all results
7. System can compare against baseline for regression detection

## Features

- Parallel execution (configurable)
- Timeout handling
- Error recovery (continue on individual test failures)
- Progress tracking
- Detailed reporting
- Baseline comparison
- Regression detection

