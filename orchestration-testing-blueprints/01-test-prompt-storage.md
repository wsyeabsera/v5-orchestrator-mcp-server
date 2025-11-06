# TestPrompt Storage Blueprint

## Overview

TestPrompt model for storing user prompts separately from executions. This enables professional prompt management, versioning, categorization, and reuse across multiple test runs.

## Purpose

- Store user prompts independently of executions
- Enable prompt reuse across multiple test runs
- Track prompt metadata and expected outcomes
- Maintain execution statistics per prompt
- Support prompt versioning and categorization

## Data Model

### TestPrompt Model

```typescript
import mongoose, { Schema, Document } from 'mongoose';

export interface ITestPrompt extends Document {
  promptId: string; // Unique identifier (e.g., "prompt_20240101_001")
  query: string; // The user prompt/query
  name?: string; // Optional name/description
  description?: string; // Detailed description
  
  // Categorization
  categories: string[]; // e.g., ['facility-ops', 'inspection', 'compliance']
  tags: string[]; // Additional tags for filtering
  version: string; // Version identifier (e.g., "v1.0", "v2.1")
  
  // Expected outcomes (optional)
  expectedOutcome?: {
    success: boolean; // Expected success status
    expectedPhases?: string[]; // Expected phases: ['thought', 'plan', 'execution', 'summary']
    maxDuration?: number; // Maximum expected execution time in ms
    expectedResults?: any; // Optional expected results structure
  };
  
  // Metadata
  metadata?: {
    difficulty?: 'easy' | 'medium' | 'hard';
    priority?: 'low' | 'medium' | 'high';
    source?: string; // 'user', 'synthetic', 'production', 'manual'
    domain?: string; // Business domain (e.g., 'facility-management')
    author?: string; // Who created this prompt
  };
  
  // Execution statistics (updated after runs)
  stats?: {
    executionCount: number; // Total number of times executed
    successCount: number; // Number of successful executions
    failureCount: number; // Number of failed executions
    averageLatency: number; // Average execution time in ms
    lastExecutedAt?: Date; // Last execution timestamp
    lastExecutionId?: string; // Last execution ID
  };
  
  createdAt: Date;
  updatedAt: Date;
}

const TestPromptSchema = new Schema<ITestPrompt>(
  {
    promptId: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    query: {
      type: String,
      required: true,
      index: true, // For text search
    },
    name: String,
    description: String,
    categories: {
      type: [String],
      required: true,
      default: [],
      index: true,
    },
    tags: {
      type: [String],
      required: true,
      default: [],
      index: true,
    },
    version: {
      type: String,
      required: true,
      default: 'v1.0',
    },
    expectedOutcome: {
      success: Boolean,
      expectedPhases: [String],
      maxDuration: Number,
      expectedResults: Schema.Types.Mixed,
    },
    metadata: {
      difficulty: {
        type: String,
        enum: ['easy', 'medium', 'hard'],
      },
      priority: {
        type: String,
        enum: ['low', 'medium', 'high'],
      },
      source: String,
      domain: String,
      author: String,
    },
    stats: {
      executionCount: { type: Number, default: 0 },
      successCount: { type: Number, default: 0 },
      failureCount: { type: Number, default: 0 },
      averageLatency: { type: Number, default: 0 },
      lastExecutedAt: Date,
      lastExecutionId: String,
    },
  },
  {
    timestamps: true,
  }
);

// Indexes for efficient querying
TestPromptSchema.index({ categories: 1, tags: 1 });
TestPromptSchema.index({ version: 1 });
TestPromptSchema.index({ 'metadata.difficulty': 1 });
TestPromptSchema.index({ 'stats.lastExecutedAt': -1 });

export const TestPrompt = mongoose.model<ITestPrompt>('TestPrompt', TestPromptSchema);
```

## Tools to Create

### `create_test_prompt`

Create a new test prompt with metadata and expected outcomes.

**Input Schema:**
```typescript
{
  query: string; // Required: The user prompt
  name?: string; // Optional: Name/description
  description?: string; // Optional: Detailed description
  categories: string[]; // Required: Array of categories (min 1)
  tags: string[]; // Required: Array of tags (min 1)
  version?: string; // Optional: Version (default: "v1.0")
  expectedOutcome?: {
    success: boolean;
    expectedPhases?: string[];
    maxDuration?: number;
    expectedResults?: any;
  };
  metadata?: {
    difficulty?: 'easy' | 'medium' | 'hard';
    priority?: 'low' | 'medium' | 'high';
    source?: string;
    domain?: string;
    author?: string;
  };
}
```

**Output:**
```typescript
{
  success: true,
  data: {
    promptId: string,
    query: string,
    // ... all fields
  }
}
```

**Implementation Notes:**
- Generate unique `promptId` (e.g., `prompt_${Date.now()}_${random}`)
- Validate categories and tags are non-empty arrays
- Set default version if not provided
- Initialize stats with zero values

### `get_test_prompt`

Retrieve a test prompt by promptId.

**Input Schema:**
```typescript
{
  promptId: string; // Required
}
```

**Output:**
```typescript
{
  success: true,
  data: ITestPrompt
}
```

### `list_test_prompts`

List test prompts with optional filters.

**Input Schema:**
```typescript
{
  categories?: string[]; // Filter by categories
  tags?: string[]; // Filter by tags
  version?: string; // Filter by version
  difficulty?: 'easy' | 'medium' | 'hard'; // Filter by difficulty
  priority?: 'low' | 'medium' | 'high'; // Filter by priority
  source?: string; // Filter by source
  limit?: number; // Default: 50
  skip?: number; // Default: 0
  sortBy?: 'createdAt' | 'lastExecutedAt' | 'executionCount'; // Default: 'createdAt'
  sortOrder?: 'asc' | 'desc'; // Default: 'desc'
}
```

**Output:**
```typescript
{
  success: true,
  data: {
    prompts: ITestPrompt[],
    total: number,
    limit: number,
    skip: number,
    hasMore: boolean
  }
}
```

### `update_test_prompt`

Update an existing test prompt.

**Input Schema:**
```typescript
{
  promptId: string; // Required
  query?: string;
  name?: string;
  description?: string;
  categories?: string[];
  tags?: string[];
  version?: string;
  expectedOutcome?: {
    success?: boolean;
    expectedPhases?: string[];
    maxDuration?: number;
    expectedResults?: any;
  };
  metadata?: {
    difficulty?: 'easy' | 'medium' | 'hard';
    priority?: 'low' | 'medium' | 'high';
    source?: string;
    domain?: string;
    author?: string;
  };
}
```

**Output:**
```typescript
{
  success: true,
  data: ITestPrompt // Updated prompt
}
```

**Implementation Notes:**
- Only update provided fields
- Maintain stats separately (updated by execution system)
- Validate enum values if provided

### `delete_test_prompt`

Delete a test prompt.

**Input Schema:**
```typescript
{
  promptId: string; // Required
}
```

**Output:**
```typescript
{
  success: true,
  message: "Test prompt deleted successfully"
}
```

**Implementation Notes:**
- Check if prompt is referenced in any TestSuite before deletion
- Optionally soft delete (add `deletedAt` field) instead of hard delete

## Integration with OrchestratorExecution

TestPrompt is separate from OrchestratorExecution but linked through:

1. **TestRun Results**: TestRun stores `promptId` in each result
2. **Execution Statistics**: Stats updated after each execution
3. **Query Reference**: TestPrompt.query used as `userQuery` in execute_orchestration

## Statistics Update Flow

When a prompt is executed:

1. Execution completes (via execute_orchestration)
2. TestRun result created with promptId reference
3. TestPrompt stats updated:
   - `executionCount++`
   - `successCount++` or `failureCount++` based on result
   - `averageLatency` recalculated
   - `lastExecutedAt` updated
   - `lastExecutionId` set

## Implementation Files

- `src/models/TestPrompt.ts` - Model definition
- `src/tools/testPromptTools.ts` - Tool implementations
- `src/schemas/testPromptSchemas.ts` - Zod schemas for validation

## Example Usage

```typescript
// Create a test prompt
await create_test_prompt({
  query: "Analyze facility compliance status for facility ID 12345",
  name: "Facility Compliance Analysis",
  description: "Test prompt for facility compliance analysis",
  categories: ["facility-ops", "compliance"],
  tags: ["facility", "compliance", "analysis"],
  version: "v1.0",
  expectedOutcome: {
    success: true,
    expectedPhases: ["thought", "plan", "execution", "summary"],
    maxDuration: 30000,
  },
  metadata: {
    difficulty: "medium",
    priority: "high",
    source: "production",
    domain: "facility-management",
  },
});

// List prompts by category
await list_test_prompts({
  categories: ["facility-ops"],
  limit: 20,
});

// Update prompt
await update_test_prompt({
  promptId: "prompt_123",
  tags: ["facility", "compliance", "analysis", "updated"],
});
```

