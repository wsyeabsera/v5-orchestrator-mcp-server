import { z } from 'zod';

// TestPrompt schemas
export const createTestPromptSchema = z.object({
  query: z.string().min(1).describe('The user prompt/query'),
  name: z.string().optional().describe('Optional name/description'),
  description: z.string().optional().describe('Detailed description'),
  categories: z.array(z.string()).min(1).describe('Array of categories (min 1)'),
  tags: z.array(z.string()).min(1).describe('Array of tags (min 1)'),
  version: z.string().optional().default('v1.0').describe('Version identifier (default: "v1.0")'),
  expectedOutcome: z.object({
    success: z.boolean(),
    expectedPhases: z.array(z.string()).optional(),
    maxDuration: z.number().optional(),
    expectedResults: z.any().optional(),
  }).optional().describe('Expected outcome definition'),
  userInputs: z.array(z.object({
    stepId: z.string().optional().describe('Optional: specific step, or applies to any step'),
    field: z.string().describe('Field name that needs input'),
    value: z.any().describe('Value to provide'),
    description: z.string().optional().describe('Description of what this input is for'),
    order: z.number().optional().describe('Order for sequential inputs (1, 2, 3...)'),
  })).optional().describe('User inputs for automated testing (static configuration)'),
  metadata: z.object({
    difficulty: z.enum(['easy', 'medium', 'hard']).optional(),
    priority: z.enum(['low', 'medium', 'high']).optional(),
    source: z.string().optional(),
    domain: z.string().optional(),
    author: z.string().optional(),
  }).optional().describe('Metadata for the prompt'),
});

export const getTestPromptSchema = z.object({
  promptId: z.string().describe('TestPrompt ID'),
});

export const listTestPromptsSchema = z.object({
  categories: z.array(z.string()).optional().describe('Filter by categories'),
  tags: z.array(z.string()).optional().describe('Filter by tags'),
  version: z.string().optional().describe('Filter by version'),
  difficulty: z.enum(['easy', 'medium', 'hard']).optional().describe('Filter by difficulty'),
  priority: z.enum(['low', 'medium', 'high']).optional().describe('Filter by priority'),
  source: z.string().optional().describe('Filter by source'),
  limit: z.number().optional().default(50).describe('Maximum number of results (default: 50)'),
  skip: z.number().optional().default(0).describe('Number of results to skip (default: 0)'),
  sortBy: z.enum(['createdAt', 'lastExecutedAt', 'executionCount']).optional().default('createdAt').describe('Sort field'),
  sortOrder: z.enum(['asc', 'desc']).optional().default('desc').describe('Sort order'),
});

export const updateTestPromptSchema = z.object({
  promptId: z.string().describe('TestPrompt ID'),
  query: z.string().min(1).optional().describe('The user prompt/query'),
  name: z.string().optional().describe('Optional name/description'),
  description: z.string().optional().describe('Detailed description'),
  categories: z.array(z.string()).min(1).optional().describe('Array of categories'),
  tags: z.array(z.string()).min(1).optional().describe('Array of tags'),
  version: z.string().optional().describe('Version identifier'),
  expectedOutcome: z.object({
    success: z.boolean(),
    expectedPhases: z.array(z.string()).optional(),
    maxDuration: z.number().optional(),
    expectedResults: z.any().optional(),
  }).optional().describe('Expected outcome definition'),
  userInputs: z.array(z.object({
    stepId: z.string().optional().describe('Optional: specific step, or applies to any step'),
    field: z.string().describe('Field name that needs input'),
    value: z.any().describe('Value to provide'),
    description: z.string().optional().describe('Description of what this input is for'),
    order: z.number().optional().describe('Order for sequential inputs (1, 2, 3...)'),
  })).optional().describe('User inputs for automated testing (static configuration)'),
  metadata: z.object({
    difficulty: z.enum(['easy', 'medium', 'hard']).optional(),
    priority: z.enum(['low', 'medium', 'high']).optional(),
    source: z.string().optional(),
    domain: z.string().optional(),
    author: z.string().optional(),
  }).optional().describe('Metadata for the prompt'),
});

export const deleteTestPromptSchema = z.object({
  promptId: z.string().describe('TestPrompt ID'),
});

export const bulkDeleteTestPromptsSchema = z.object({
  // Filter options (same as list_test_prompts)
  categories: z.array(z.string()).optional().describe('Filter by categories'),
  tags: z.array(z.string()).optional().describe('Filter by tags'),
  version: z.string().optional().describe('Filter by version'),
  difficulty: z.enum(['easy', 'medium', 'hard']).optional().describe('Filter by difficulty'),
  priority: z.enum(['low', 'medium', 'high']).optional().describe('Filter by priority'),
  source: z.string().optional().describe('Filter by source'),
  
  // Bulk operation options
  promptIds: z.array(z.string()).optional().describe('Specific prompt IDs to delete (overrides filters)'),
  dryRun: z.boolean().optional().default(false).describe('If true, only return count without deleting'),
  confirmation: z.string().optional().describe('Confirmation string required for actual deletion'),
  limit: z.number().optional().default(100).describe('Maximum number of prompts to delete in one operation'),
});

export const bulkCreateTestPromptsSchema = z.object({
  prompts: z.array(createTestPromptSchema).min(1).max(100).describe('Array of test prompts to create'),
  skipDuplicates: z.boolean().optional().default(false).describe('Skip prompts that already exist (based on query and categories)'),
});

