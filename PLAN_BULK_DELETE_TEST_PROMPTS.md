# Plan: Bulk Delete Test Prompts

## Overview
Add a `bulk_delete_test_prompts` tool to allow deleting multiple test prompts in a single operation, with optional filtering and confirmation.

## Goals
1. Enable efficient deletion of multiple test prompts
2. Support filtering by categories, tags, version, etc.
3. Provide safety mechanisms (confirmation, dry-run mode)
4. Return detailed results (count of deleted, failed, etc.)

## Implementation Steps

### Step 1: Create Schema
**File:** `orchestrator-server/src/tools/schemas/testPromptSchemas.ts`

Add new schema:
```typescript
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
```

### Step 2: Implement Tool Handler
**File:** `orchestrator-server/src/tools/testPromptTools.ts`

Add new tool:
```typescript
bulk_delete_test_prompts: {
  description: 'Delete multiple test prompts based on filters or specific IDs',
  inputSchema: zodToJsonSchema(bulkDeleteTestPromptsSchema, { $refStrategy: 'none' }),
  handler: async (args: z.infer<typeof bulkDeleteTestPromptsSchema>) => {
    try {
      const validatedArgs = bulkDeleteTestPromptsSchema.parse(args);
      const {
        categories,
        tags,
        version,
        difficulty,
        priority,
        source,
        promptIds,
        dryRun = false,
        confirmation,
        limit = 100,
      } = validatedArgs;

      // Build filter (same logic as list_test_prompts)
      const filter: Record<string, any> = {};
      
      if (promptIds && promptIds.length > 0) {
        // If specific IDs provided, use those
        filter.promptId = { $in: promptIds };
      } else {
        // Otherwise use filter criteria
        if (categories && categories.length > 0) {
          filter.categories = { $in: categories };
        }
        if (tags && tags.length > 0) {
          filter.tags = { $in: tags };
        }
        if (version) {
          filter.version = version;
        }
        if (difficulty) {
          filter['metadata.difficulty'] = difficulty;
        }
        if (priority) {
          filter['metadata.priority'] = priority;
        }
        if (source) {
          filter['metadata.source'] = source;
        }
      }

      // Count matching prompts
      const count = await TestPrompt.countDocuments(filter);
      
      if (count === 0) {
        return createSuccessResponse({
          message: 'No test prompts found matching the criteria',
          deleted: 0,
          total: 0,
        });
      }

      // Safety check: require confirmation for large deletions
      if (!dryRun && count > 10 && !confirmation) {
        const expectedConfirmation = `DELETE ${count} TEST PROMPTS`;
        return createErrorResponse({
          requiresConfirmation: true,
          message: `⚠️ Warning: This will delete ${count} test prompts. This action cannot be undone.`,
          expectedConfirmation,
          count,
        });
      }

      // Verify confirmation if provided
      if (!dryRun && count > 10) {
        const expectedConfirmation = `DELETE ${count} TEST PROMPTS`;
        if (confirmation !== expectedConfirmation) {
          return createErrorResponse({
            requiresConfirmation: true,
            message: `Invalid confirmation. Expected: ${expectedConfirmation}`,
            expectedConfirmation,
            count,
          });
        }
      }

      if (dryRun) {
        // Return count without deleting
        return createSuccessResponse({
          message: `Dry run: Would delete ${count} test prompts`,
          wouldDelete: count,
          total: count,
          dryRun: true,
        });
      }

      // Perform deletion
      const result = await TestPrompt.deleteMany(filter).limit(limit);
      
      logger.info(`[bulk_delete_test_prompts] Deleted ${result.deletedCount} prompts`);

      return createSuccessResponse({
        message: `Successfully deleted ${result.deletedCount} test prompts`,
        deleted: result.deletedCount,
        total: count,
      });
    } catch (error: any) {
      logger.error('[bulk_delete_test_prompts] Error:', error);
      return handleToolError(error, 'bulk deleting test prompts');
    }
  },
},
```

### Step 3: Export Schema
**File:** `orchestrator-server/src/tools/schemas/testPromptSchemas.ts`

Add to exports:
```typescript
export {
  // ... existing exports
  bulkDeleteTestPromptsSchema,
};
```

### Step 4: Register Tool
**File:** `orchestrator-server/src/tools/testPromptTools.ts`

Import schema:
```typescript
import {
  // ... existing imports
  bulkDeleteTestPromptsSchema,
} from './schemas/testPromptSchemas.js';
```

### Step 5: Update Tool Registration
**File:** `orchestrator-server/src/tools/index.ts` (or wherever tools are registered)

Ensure the new tool is exported and registered with the MCP server.

## Usage Examples

### Example 1: Delete all prompts (with confirmation)
```typescript
// First call - requires confirmation
await bulk_delete_test_prompts({
  dryRun: false,
  // No filters = delete all
});

// Response: requiresConfirmation: true, count: 50

// Second call - with confirmation
await bulk_delete_test_prompts({
  confirmation: "DELETE 50 TEST PROMPTS"
});
```

### Example 2: Delete by category
```typescript
await bulk_delete_test_prompts({
  categories: ["facility-management"],
  confirmation: "DELETE 8 TEST PROMPTS"
});
```

### Example 3: Delete specific prompts
```typescript
await bulk_delete_test_prompts({
  promptIds: ["prompt_123", "prompt_456", "prompt_789"]
});
```

### Example 4: Dry run (preview)
```typescript
await bulk_delete_test_prompts({
  categories: ["test"],
  dryRun: true
});
// Returns: wouldDelete: 5, dryRun: true
```

## Safety Features

1. **Confirmation Required**: For deletions > 10 prompts, requires explicit confirmation
2. **Dry Run Mode**: Preview deletion count without actually deleting
3. **Limit**: Maximum 100 prompts per operation (configurable)
4. **Filtering**: Can target specific prompts or use filters
5. **Logging**: All bulk deletions are logged

## Testing Checklist

- [ ] Delete all prompts (with confirmation)
- [ ] Delete by category
- [ ] Delete by tags
- [ ] Delete specific prompt IDs
- [ ] Dry run mode
- [ ] Confirmation validation
- [ ] Error handling (invalid IDs, no matches)
- [ ] Limit enforcement
- [ ] Logging verification

## Related Files

- `orchestrator-server/src/tools/schemas/testPromptSchemas.ts`
- `orchestrator-server/src/tools/testPromptTools.ts`
- `orchestrator-server/src/models/TestPrompt.ts`

