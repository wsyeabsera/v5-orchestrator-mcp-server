import { z } from 'zod';

// TestSuite schemas
export const createTestSuiteSchema = z.object({
  name: z.string().min(1).describe('Suite name'),
  description: z.string().optional().describe('Suite description'),
  category: z.string().optional().describe('Suite category'),
  version: z.string().optional().default('v1.0').describe('Version identifier (default: "v1.0")'),
  testCases: z.array(z.object({
    promptId: z.string().describe('Reference to TestPrompt'),
    id: z.string().optional().describe('Test case ID (auto-generated if not provided)'),
    expectedOutcome: z.object({
      success: z.boolean(),
      expectedResults: z.any().optional(),
      expectedPhases: z.array(z.string()).optional(),
      maxDuration: z.number().optional(),
    }).optional().describe('Override expected outcome (optional)'),
    metadata: z.object({
      tags: z.array(z.string()).optional(),
      difficulty: z.enum(['easy', 'medium', 'hard']).optional(),
      category: z.string().optional(),
      description: z.string().optional(),
    }).optional().describe('Test case metadata'),
  })).min(1).describe('Array of test cases (min 1)'),
  metadata: z.object({
    author: z.string().optional(),
    source: z.string().optional(),
    tags: z.array(z.string()).optional(),
  }).optional().describe('Suite metadata'),
});

export const getTestSuiteSchema = z.object({
  suiteId: z.string().describe('TestSuite ID'),
});

export const listTestSuitesSchema = z.object({
  category: z.string().optional().describe('Filter by category'),
  version: z.string().optional().describe('Filter by version'),
  tags: z.array(z.string()).optional().describe('Filter by metadata tags'),
  limit: z.number().optional().default(50).describe('Maximum number of results (default: 50)'),
  skip: z.number().optional().default(0).describe('Number of results to skip (default: 0)'),
  sortBy: z.enum(['createdAt', 'name', 'testCaseCount']).optional().default('createdAt').describe('Sort field'),
  sortOrder: z.enum(['asc', 'desc']).optional().default('desc').describe('Sort order'),
});

export const updateTestSuiteSchema = z.object({
  suiteId: z.string().describe('TestSuite ID'),
  name: z.string().min(1).optional().describe('Suite name'),
  description: z.string().optional().describe('Suite description'),
  category: z.string().optional().describe('Suite category'),
  version: z.string().optional().describe('Version identifier'),
  testCases: z.array(z.object({
    promptId: z.string().describe('Reference to TestPrompt'),
    id: z.string().optional().describe('Test case ID'),
    expectedOutcome: z.object({
      success: z.boolean(),
      expectedResults: z.any().optional(),
      expectedPhases: z.array(z.string()).optional(),
      maxDuration: z.number().optional(),
    }).optional().describe('Override expected outcome'),
    metadata: z.object({
      tags: z.array(z.string()).optional(),
      difficulty: z.enum(['easy', 'medium', 'hard']).optional(),
      category: z.string().optional(),
      description: z.string().optional(),
    }).optional().describe('Test case metadata'),
  })).optional().describe('Array of test cases'),
  metadata: z.object({
    author: z.string().optional(),
    source: z.string().optional(),
    tags: z.array(z.string()).optional(),
  }).optional().describe('Suite metadata'),
});

export const deleteTestSuiteSchema = z.object({
  suiteId: z.string().describe('TestSuite ID'),
});

