# Plan: Fix list_test_prompts Tool

## Problem
The `list_test_prompts` tool appears to be timing out or not returning results when called via MCP.

## Potential Issues

1. **Large Response Size**: If there are many prompts, the response might be too large
2. **MongoDB Query Performance**: Slow queries without proper indexes
3. **MCP Response Format**: Response might not be properly formatted for MCP
4. **Timeout Issues**: Default timeout might be too short
5. **Error Handling**: Errors might not be properly surfaced

## Investigation Steps

### Step 1: Check MongoDB Indexes
**File:** `orchestrator-server/src/models/TestPrompt.ts`

Verify indexes exist:
```typescript
// Should have indexes on:
- categories
- tags
- version
- metadata.difficulty
- metadata.priority
- metadata.source
- createdAt
- stats.lastExecutedAt
- stats.executionCount
```

### Step 2: Add Response Size Limits
**File:** `orchestrator-server/src/tools/testPromptTools.ts`

Add pagination and response size limits:
```typescript
list_test_prompts: {
  // ... existing code
  
  handler: async (args: z.infer<typeof listTestPromptsSchema>) => {
    try {
      // ... existing validation
      
      // Enforce maximum limit
      const maxLimit = 1000; // Prevent extremely large responses
      const effectiveLimit = Math.min(limit, maxLimit);
      
      // Add timeout handling
      const queryPromise = TestPrompt.find(filter)
        .sort(sort)
        .limit(effectiveLimit)
        .skip(skip)
        .lean();
      
      // Add timeout
      const timeoutPromise = new Promise((_, reject) => {
        setTimeout(() => reject(new Error('Query timeout')), 30000); // 30s timeout
      });
      
      const prompts = await Promise.race([queryPromise, timeoutPromise]);
      
      // ... rest of handler
    }
  }
}
```

### Step 3: Improve Error Handling
**File:** `orchestrator-server/src/tools/testPromptTools.ts`

Add better error messages:
```typescript
} catch (error: any) {
  logger.error('[list_test_prompts] Error:', error);
  
  // Check for specific error types
  if (error.message?.includes('timeout')) {
    return createErrorResponse('Query timed out. Try reducing limit or adding filters.');
  }
  
  if (error.name === 'MongoError') {
    return createErrorResponse(`Database error: ${error.message}`);
  }
  
  return handleToolError(error, 'listing test prompts');
}
```

### Step 4: Add Response Streaming (Optional)
For very large result sets, consider streaming results, but for now, pagination should suffice.

### Step 5: Add Query Performance Monitoring
```typescript
const startTime = Date.now();
const prompts = await TestPrompt.find(filter)
  .sort(sort)
  .limit(effectiveLimit)
  .skip(skip)
  .lean();
const queryTime = Date.now() - startTime;

if (queryTime > 5000) {
  logger.warn(`[list_test_prompts] Slow query: ${queryTime}ms`);
}
```

## Implementation Steps

### Step 1: Verify Indexes
```bash
# Check if indexes exist
cd orchestrator-server
# Review TestPrompt.ts model for index definitions
```

### Step 2: Update Handler
- Add max limit enforcement
- Add timeout handling
- Improve error messages
- Add performance logging

### Step 3: Test
- Test with 0 prompts
- Test with 10 prompts
- Test with 100 prompts
- Test with filters
- Test with pagination (skip/limit)
- Test timeout scenario

### Step 4: Add Monitoring
- Log slow queries
- Track response sizes
- Monitor error rates

## Quick Fixes

### Fix 1: Reduce Default Limit
```typescript
limit: z.number().optional().default(50).max(100).describe('Maximum number of results (default: 50, max: 100)'),
```

### Fix 2: Add Response Validation
```typescript
// Ensure response is serializable
const response = {
  prompts: prompts.map(p => {
    // Convert MongoDB _id to string if needed
    return {
      ...p,
      _id: p._id?.toString(),
    };
  }),
  total,
  limit: effectiveLimit,
  skip,
  hasMore: skip + effectiveLimit < total,
};

return createSuccessResponse(response);
```

### Fix 3: Add Connection Check
```typescript
// At start of handler
try {
  await TestPrompt.db.readyState; // Check MongoDB connection
} catch (error) {
  return createErrorResponse('Database connection error');
}
```

## Testing Checklist

- [ ] List with 0 prompts
- [ ] List with 10 prompts
- [ ] List with 100 prompts
- [ ] List with filters (categories, tags)
- [ ] List with pagination (skip/limit)
- [ ] List with sorting
- [ ] Test timeout handling
- [ ] Test error handling (DB disconnected)
- [ ] Test large response (1000+ prompts)
- [ ] Verify MCP response format

## Files to Modify

1. `orchestrator-server/src/tools/testPromptTools.ts` - Main handler
2. `orchestrator-server/src/tools/schemas/testPromptSchemas.ts` - Schema validation
3. `orchestrator-server/src/models/TestPrompt.ts` - Index definitions

