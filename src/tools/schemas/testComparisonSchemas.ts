import { z } from 'zod';

// TestComparison schemas
export const compareTestRunsSchema = z.object({
  runId1: z.string().describe('First test run ID'),
  runId2: z.string().describe('Second test run ID'),
});

export const createBaselineSchema = z.object({
  runId: z.string().describe('Test run ID to use as baseline'),
  label: z.string().describe('Baseline label/name'),
  description: z.string().optional().describe('Baseline description'),
});

export const checkRegressionSchema = z.object({
  runId: z.string().describe('Test run ID to check'),
  baselineId: z.string().describe('Baseline ID to compare against'),
});

