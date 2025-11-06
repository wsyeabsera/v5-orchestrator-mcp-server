# TestSuite Management Blueprint

## Overview

TestSuite model for organizing test prompts into testable collections. Enables grouping related prompts, managing test cases, and versioning test suites for regression testing.

## Purpose

- Organize test prompts into logical test suites
- Manage test cases with metadata and expected outcomes
- Support suite versioning for tracking changes over time
- Enable bulk execution of related test cases
- Link test cases to TestPrompt records for reuse

## Data Model

### TestSuite Model

```typescript
import mongoose, { Schema, Document, Types } from 'mongoose';

export interface ITestCase {
  id: string; // Unique within suite (e.g., "tc_001", "tc_002")
  promptId: string; // Reference to TestPrompt
  query: string; // Duplicated from TestPrompt for convenience
  
  // Override expected outcome (optional, uses TestPrompt if not provided)
  expectedOutcome?: {
    success: boolean;
    expectedResults?: any;
    expectedPhases?: string[];
    maxDuration?: number;
  };
  
  // Test case metadata
  metadata?: {
    tags: string[];
    difficulty: 'easy' | 'medium' | 'hard';
    category: string;
    description?: string;
  };
}

export interface ITestSuite extends Document {
  suiteId: string; // Unique identifier (e.g., "suite_20240101_001")
  name: string; // Suite name
  description?: string; // Suite description
  category?: string; // e.g., "general", "facility-ops", "inspection"
  version: string; // Track suite versions (e.g., "v1.0", "v2.1")
  
  testCases: ITestCase[]; // Array of test cases
  
  // Suite metadata
  metadata?: {
    author?: string;
    source?: string; // 'manual', 'imported', 'generated'
    tags?: string[];
  };
  
  createdAt: Date;
  updatedAt: Date;
}

const TestCaseSchema = new Schema<ITestCase>(
  {
    id: {
      type: String,
      required: true,
    },
    promptId: {
      type: String,
      required: true,
      index: true,
    },
    query: {
      type: String,
      required: true,
    },
    expectedOutcome: {
      success: Boolean,
      expectedResults: Schema.Types.Mixed,
      expectedPhases: [String],
      maxDuration: Number,
    },
    metadata: {
      tags: [String],
      difficulty: {
        type: String,
        enum: ['easy', 'medium', 'hard'],
      },
      category: String,
      description: String,
    },
  },
  { _id: false }
);

const TestSuiteSchema = new Schema<ITestSuite>(
  {
    suiteId: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    name: {
      type: String,
      required: true,
    },
    description: String,
    category: {
      type: String,
      index: true,
    },
    version: {
      type: String,
      required: true,
      default: 'v1.0',
    },
    testCases: {
      type: [TestCaseSchema],
      required: true,
      default: [],
    },
    metadata: {
      author: String,
      source: String,
      tags: [String],
    },
  },
  {
    timestamps: true,
  }
);

// Indexes
TestSuiteSchema.index({ category: 1, version: 1 });
TestSuiteSchema.index({ 'testCases.promptId': 1 });

export const TestSuite = mongoose.model<ITestSuite>('TestSuite', TestSuiteSchema);
```

## Test Case Structure

Each test case in a suite:

1. **References TestPrompt**: Links to stored prompt via `promptId`
2. **Duplicates Query**: Stores query for convenience (avoids lookup)
3. **Overrides Expected Outcome**: Can override TestPrompt's expected outcome
4. **Has Metadata**: Test case specific metadata (tags, difficulty, etc.)

## Tools to Create

### `create_test_suite`

Create a new test suite with test cases.

**Input Schema:**
```typescript
{
  name: string; // Required: Suite name
  description?: string; // Optional: Suite description
  category?: string; // Optional: Suite category
  version?: string; // Optional: Version (default: "v1.0")
  testCases: Array<{
    promptId: string; // Required: Reference to TestPrompt
    id?: string; // Optional: Test case ID (auto-generated if not provided)
    expectedOutcome?: {
      success: boolean;
      expectedResults?: any;
      expectedPhases?: string[];
      maxDuration?: number;
    };
    metadata?: {
      tags?: string[];
      difficulty?: 'easy' | 'medium' | 'hard';
      category?: string;
      description?: string;
    };
  }>; // Required: Array of test cases (min 1)
  metadata?: {
    author?: string;
    source?: string;
    tags?: string[];
  };
}
```

**Output:**
```typescript
{
  success: true,
  data: {
    suiteId: string,
    name: string,
    // ... all fields
  }
}
```

**Implementation Notes:**
- Generate unique `suiteId` (e.g., `suite_${Date.now()}_${random}`)
- Validate all `promptId` references exist in TestPrompt collection
- Auto-generate test case IDs if not provided (e.g., "tc_001", "tc_002")
- Fetch and duplicate `query` from TestPrompt for each test case
- Validate test cases array is non-empty

### `get_test_suite`

Retrieve a test suite by suiteId.

**Input Schema:**
```typescript
{
  suiteId: string; // Required
}
```

**Output:**
```typescript
{
  success: true,
  data: ITestSuite
}
```

### `list_test_suites`

List test suites with optional filters.

**Input Schema:**
```typescript
{
  category?: string; // Filter by category
  version?: string; // Filter by version
  tags?: string[]; // Filter by metadata tags
  limit?: number; // Default: 50
  skip?: number; // Default: 0
  sortBy?: 'createdAt' | 'name' | 'testCaseCount'; // Default: 'createdAt'
  sortOrder?: 'asc' | 'desc'; // Default: 'desc'
}
```

**Output:**
```typescript
{
  success: true,
  data: {
    suites: ITestSuite[],
    total: number,
    limit: number,
    skip: number,
    hasMore: boolean
  }
}
```

### `update_test_suite`

Update an existing test suite.

**Input Schema:**
```typescript
{
  suiteId: string; // Required
  name?: string;
  description?: string;
  category?: string;
  version?: string;
  testCases?: Array<{
    promptId: string;
    id?: string;
    expectedOutcome?: {
      success: boolean;
      expectedResults?: any;
      expectedPhases?: string[];
      maxDuration?: number;
    };
    metadata?: {
      tags?: string[];
      difficulty?: 'easy' | 'medium' | 'hard';
      category?: string;
      description?: string;
    };
  }>;
  metadata?: {
    author?: string;
    source?: string;
    tags?: string[];
  };
}
```

**Output:**
```typescript
{
  success: true,
  data: ITestSuite // Updated suite
}
```

**Implementation Notes:**
- Validate promptId references when updating testCases
- Update query field when testCases are updated
- Maintain test case ID uniqueness within suite

### `delete_test_suite`

Delete a test suite.

**Input Schema:**
```typescript
{
  suiteId: string; // Required
}
```

**Output:**
```typescript
{
  success: true,
  message: "Test suite deleted successfully"
}
```

**Implementation Notes:**
- Check if suite is referenced in any TestRun before deletion
- Optionally soft delete instead of hard delete

## Test Case Management

### Adding Test Cases

When adding test cases to a suite:

1. Validate `promptId` exists in TestPrompt
2. Fetch query from TestPrompt
3. Generate unique test case ID if not provided
4. Merge expected outcome (test case overrides TestPrompt)
5. Store test case in suite

### Removing Test Cases

When removing test cases:

1. Validate test case ID exists in suite
2. Remove from testCases array
3. Update suite version if needed

### Updating Test Cases

When updating test cases:

1. Find test case by ID
2. Update provided fields
3. Re-fetch query from TestPrompt if promptId changed
4. Validate new promptId exists if changed

## Suite Versioning

Version tracking enables:

1. **Change Tracking**: Track suite changes over time
2. **Regression Testing**: Compare runs across versions
3. **Baseline Management**: Establish baselines per version
4. **Rollback**: Revert to previous suite versions

Version format: `v{major}.{minor}` (e.g., "v1.0", "v2.1")

When updating a suite:
- Increment version if test cases change significantly
- Maintain version history in TestRun records

## Integration with TestPrompt

TestSuite references TestPrompt through:

1. **promptId Reference**: Each test case references a TestPrompt
2. **Query Duplication**: Query stored in test case for convenience
3. **Expected Outcome Override**: Test case can override TestPrompt's expected outcome
4. **Validation**: Ensure all promptId references exist

## Implementation Files

- `src/models/TestSuite.ts` - Model definition
- `src/tools/testSuiteTools.ts` - Tool implementations
- `src/schemas/testSuiteSchemas.ts` - Zod schemas for validation

## Example Usage

```typescript
// Create a test suite
await create_test_suite({
  name: "Facility Operations Test Suite",
  description: "Comprehensive test suite for facility operations",
  category: "facility-ops",
  version: "v1.0",
  testCases: [
    {
      promptId: "prompt_123",
      id: "tc_001",
      metadata: {
        difficulty: "easy",
        category: "compliance",
        tags: ["facility", "compliance"],
      },
    },
    {
      promptId: "prompt_456",
      id: "tc_002",
      expectedOutcome: {
        success: true,
        maxDuration: 45000, // Override TestPrompt's maxDuration
      },
      metadata: {
        difficulty: "hard",
        category: "inspection",
      },
    },
  ],
  metadata: {
    author: "test-team",
    source: "manual",
    tags: ["facility", "operations"],
  },
});

// List suites by category
await list_test_suites({
  category: "facility-ops",
  limit: 20,
});

// Update suite - add test case
await update_test_suite({
  suiteId: "suite_123",
  testCases: [
    // ... existing test cases
    {
      promptId: "prompt_789",
      id: "tc_003",
    },
  ],
  version: "v1.1", // Increment version
});
```

