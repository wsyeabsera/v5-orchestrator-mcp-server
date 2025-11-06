# Plan: Update Orchestrator Management Tools

## Overview
Improve and enhance the orchestrator management MCP server tools for better reliability, performance, and functionality.

## Goals
1. Fix timeout and performance issues
2. Add bulk operations where needed
3. Improve error handling and logging
4. Add validation and safety checks
5. Enhance response formats

## Tools to Update

### 1. Test Prompt Tools
**File:** `orchestrator-server/src/tools/testPromptTools.ts`

#### Current Tools:
- ✅ `create_test_prompt`
- ✅ `get_test_prompt`
- ⚠️ `list_test_prompts` (needs fixing)
- ✅ `update_test_prompt`
- ✅ `delete_test_prompt`
- ❌ `bulk_delete_test_prompts` (needs adding)

#### Updates Needed:
1. **Fix `list_test_prompts`** (see PLAN_FIX_LIST_TEST_PROMPTS.md)
2. **Add `bulk_delete_test_prompts`** (see PLAN_BULK_DELETE_TEST_PROMPTS.md)
3. **Add `bulk_create_test_prompts`** (optional, for importing JSON files)

### 2. Test Suite Tools
**File:** `orchestrator-server/src/tools/testSuiteTools.ts`

#### Potential Improvements:
- Add bulk operations
- Improve error messages
- Add validation

### 3. Test Execution Tools
**File:** `orchestrator-server/src/tools/testExecutionTools.ts`

#### Potential Improvements:
- Add timeout handling
- Improve progress reporting
- Add cancellation support

## Implementation Plan

### Phase 1: Critical Fixes (Priority: High)

#### 1.1 Fix list_test_prompts
- Add timeout handling
- Enforce max limit
- Improve error messages
- Add performance logging
- **Estimated Time:** 2 hours

#### 1.2 Add bulk_delete_test_prompts
- Create schema
- Implement handler
- Add safety checks
- Add tests
- **Estimated Time:** 3 hours

### Phase 2: Enhancements (Priority: Medium)

#### 2.1 Add bulk_create_test_prompts
- Create schema for array of prompts
- Implement batch creation
- Add validation
- Return creation results
- **Estimated Time:** 2 hours

#### 2.2 Improve Error Handling
- Standardize error responses
- Add error codes
- Improve logging
- **Estimated Time:** 2 hours

### Phase 3: Performance (Priority: Medium)

#### 3.1 Add Caching (Optional)
- Cache list results
- Invalidate on create/update/delete
- **Estimated Time:** 4 hours

#### 3.2 Optimize Queries
- Review indexes
- Add query optimization
- **Estimated Time:** 2 hours

## Detailed Implementation

### Step 1: Update Tool Registration
**File:** `orchestrator-server/src/tools/index.ts` (or main tool registration file)

Ensure all tools are properly exported:
```typescript
export { testPromptTools } from './testPromptTools.js';
export { testSuiteTools } from './testSuiteTools.js';
export { testExecutionTools } from './testExecutionTools.js';
```

### Step 2: Add Bulk Create Tool (Optional)
**File:** `orchestrator-server/src/tools/schemas/testPromptSchemas.ts`

```typescript
export const bulkCreateTestPromptsSchema = z.object({
  prompts: z.array(createTestPromptSchema).min(1).max(100).describe('Array of test prompts to create'),
  skipDuplicates: z.boolean().optional().default(false).describe('Skip prompts that already exist'),
});
```

**File:** `orchestrator-server/src/tools/testPromptTools.ts`

```typescript
bulk_create_test_prompts: {
  description: 'Create multiple test prompts at once',
  inputSchema: zodToJsonSchema(bulkCreateTestPromptsSchema, { $refStrategy: 'none' }),
  handler: async (args: z.infer<typeof bulkCreateTestPromptsSchema>) => {
    try {
      const { prompts, skipDuplicates = false } = validatedArgs;
      
      const results = [];
      const errors = [];
      
      for (const promptData of prompts) {
        try {
          // Check for duplicates if skipDuplicates is true
          if (skipDuplicates) {
            const existing = await TestPrompt.findOne({
              query: promptData.query,
              categories: promptData.categories,
            });
            if (existing) {
              results.push({ promptId: existing.promptId, skipped: true });
              continue;
            }
          }
          
          const promptId = `prompt_${Date.now()}_${Math.random().toString(36).substring(7)}`;
          const stats = {
            executionCount: 0,
            successCount: 0,
            failureCount: 0,
            averageLatency: 0,
          };
          
          const prompt = await TestPrompt.create({
            promptId,
            ...promptData,
            stats,
          });
          
          results.push({ promptId, created: true });
        } catch (error: any) {
          errors.push({ query: promptData.query, error: error.message });
        }
      }
      
      return createSuccessResponse({
        message: `Created ${results.filter(r => r.created).length} prompts`,
        created: results.filter(r => r.created).length,
        skipped: results.filter(r => r.skipped).length,
        errors: errors.length,
        results,
        errors: errors.length > 0 ? errors : undefined,
      });
    } catch (error: any) {
      return handleToolError(error, 'bulk creating test prompts');
    }
  },
},
```

### Step 3: Standardize Error Responses
**File:** `orchestrator-server/src/utils/toolHelpers.ts`

Enhance `handleToolError`:
```typescript
export function handleToolError(
  error: any,
  operation: string,
  identifier?: string,
  errorCode?: string
) {
  const errorResponse: any = {
    success: false,
    error: {
      message: error.message || `Error ${operation}`,
      code: errorCode || error.code || 'UNKNOWN_ERROR',
      operation,
    },
  };
  
  if (identifier) {
    errorResponse.error.identifier = identifier;
  }
  
  if (error.stack && process.env.NODE_ENV === 'development') {
    errorResponse.error.stack = error.stack;
  }
  
  return errorResponse;
}
```

### Step 4: Add Response Validation
Create utility to validate MCP responses:
```typescript
export function validateMCPResponse(response: any): boolean {
  // Ensure response is serializable
  try {
    JSON.stringify(response);
    return true;
  } catch (error) {
    logger.error('Response is not serializable:', error);
    return false;
  }
}
```

## Testing Strategy

### Unit Tests
- Test each tool handler
- Test error cases
- Test edge cases (empty arrays, null values, etc.)

### Integration Tests
- Test tool registration
- Test MCP server response format
- Test with actual database

### Performance Tests
- Test with large datasets
- Test timeout scenarios
- Test concurrent operations

## Migration Plan

### Step 1: Backup
- Export all existing test prompts
- Document current state

### Step 2: Deploy Fixes
- Deploy `list_test_prompts` fix
- Deploy `bulk_delete_test_prompts`
- Monitor for issues

### Step 3: Deploy Enhancements
- Deploy bulk create (if needed)
- Deploy error handling improvements
- Monitor performance

## Rollback Plan

If issues occur:
1. Revert to previous version
2. Restore from backup
3. Investigate issues
4. Fix and redeploy

## Success Criteria

- ✅ `list_test_prompts` works reliably
- ✅ `bulk_delete_test_prompts` works correctly
- ✅ All tools return proper MCP responses
- ✅ Error handling is consistent
- ✅ Performance is acceptable (< 5s for most operations)
- ✅ Tests pass

## Timeline

- **Week 1:** Fix critical issues (list_test_prompts, bulk_delete)
- **Week 2:** Add enhancements (bulk_create, error handling)
- **Week 3:** Testing and optimization
- **Week 4:** Documentation and deployment

## Related Files

- `orchestrator-server/src/tools/testPromptTools.ts`
- `orchestrator-server/src/tools/testSuiteTools.ts`
- `orchestrator-server/src/tools/testExecutionTools.ts`
- `orchestrator-server/src/tools/schemas/testPromptSchemas.ts`
- `orchestrator-server/src/utils/toolHelpers.ts`
- `orchestrator-server/src/models/TestPrompt.ts`

