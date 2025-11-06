import { z } from 'zod';

// TestExecution schemas
export const runTestSuiteSchema = z.object({
  suiteId: z.string().describe('TestSuite ID'),
  orchestratorId: z.string().describe('Orchestrator ID'),
  config: z.object({
    parallel: z.boolean().optional().default(false).describe('Run tests in parallel (default: false)'),
    maxConcurrent: z.number().optional().default(1).describe('Maximum concurrent executions (default: 1)'),
    timeout: z.number().optional().default(300000).describe('Timeout per test in ms (default: 300000)'),
    continueOnError: z.boolean().optional().default(true).describe('Continue on error (default: true)'),
  }).optional().describe('Execution configuration'),
});

export const runTestPromptSchema = z.object({
  promptId: z.string().describe('TestPrompt ID'),
  orchestratorId: z.string().describe('Orchestrator ID'),
  timeout: z.number().optional().default(300000).describe('Timeout in ms (default: 300000)'),
  stream: z.boolean().optional().default(false).describe('Enable streaming mode (default: false)'),
});

export const getTestRunSchema = z.object({
  runId: z.string().describe('TestRun ID'),
});

export const listTestRunsSchema = z.object({
  suiteId: z.string().optional().describe('Filter by suite ID'),
  orchestratorId: z.string().optional().describe('Filter by orchestrator ID'),
  status: z.enum(['running', 'completed', 'failed', 'cancelled']).optional().describe('Filter by status'),
  startDate: z.string().optional().describe('Start date (ISO date string)'),
  endDate: z.string().optional().describe('End date (ISO date string)'),
  limit: z.number().optional().default(50).describe('Maximum number of results (default: 50)'),
  skip: z.number().optional().default(0).describe('Number of results to skip (default: 0)'),
  sortBy: z.enum(['startedAt', 'successRate', 'averageLatency']).optional().default('startedAt').describe('Sort field'),
  sortOrder: z.enum(['asc', 'desc']).optional().default('desc').describe('Sort order'),
});

export const bulkExecutePromptsSchema = z.object({
  promptIds: z.array(z.string()).min(1).describe('Array of TestPrompt IDs (min 1)'),
  orchestratorId: z.string().describe('Orchestrator ID'),
  config: z.object({
    parallel: z.boolean().optional().default(false).describe('Run tests in parallel (default: false)'),
    maxConcurrent: z.number().optional().default(1).describe('Maximum concurrent executions (default: 1)'),
    timeout: z.number().optional().default(300000).describe('Timeout per test in ms (default: 300000)'),
    continueOnError: z.boolean().optional().default(true).describe('Continue on error (default: true)'),
  }).optional().describe('Execution configuration'),
});

export const provideTestUserInputSchema = z.object({
  executionId: z.string().describe('Execution ID that requires user input'),
  userInputs: z.array(z.object({
    stepId: z.string().describe('Step ID that needs input'),
    field: z.string().describe('Field name that needs input'),
    value: z.any().describe('Value to provide'),
  })).min(1).describe('Array of user inputs to provide'),
});

