# Comprehensive Plan: Fix User Input Handling in Test Executions

## Problem Analysis

### Root Cause
The test runner monitoring loop breaks immediately when execution status is `'completed'` or `'failed'` (line 397-399 in `testRunner.ts`), **BEFORE** checking if user input is required. However, the orchestrator pipeline sets execution status to `'completed'` even when user input is required (line 625 in `orchestratorPipeline.ts`), with `requiresUserInput: true` in the results.

### Current Flow (Broken)
1. Execution starts → status: `'executing'`
2. Task pauses for user input → orchestrator sets status: `'completed'` with `requiresUserInput: true`
3. Test runner checks status → sees `'completed'` → **BREAKS LOOP** (line 397)
4. User input check never happens (line 402) because loop already exited
5. Result: User inputs never provided, execution times out

### Expected Flow (Fixed)
1. Execution starts → status: `'executing'`
2. Task pauses for user input → orchestrator sets status: `'completed'` with `requiresUserInput: true`
3. Test runner checks status → sees `'completed'` → **CHECKS FOR USER INPUT FIRST**
4. If user input required → provides inputs → continues monitoring
5. If no user input required AND truly completed → breaks loop
6. Result: User inputs provided automatically, execution continues

---

## Solution Architecture

### Phase 1: Fix Status Check Logic
**Priority: CRITICAL**

#### 1.1 Reorder Status and User Input Checks
- **File**: `orchestrator-server/src/utils/testRunner.ts`
- **Location**: Lines 396-402
- **Change**: Check for user input requirements BEFORE breaking on status
- **Logic**: Only break if status is `'completed'`/`'failed'` AND no user input is required

#### 1.2 Add Helper Function: `isExecutionTrulyComplete()`
- **Purpose**: Determine if execution is truly complete (not just marked complete with pending inputs)
- **Logic**:
  ```typescript
  function isExecutionTrulyComplete(execution: any): boolean {
    // If status is 'failed', it's truly complete
    if (execution.status === 'failed') return true;
    
    // If status is 'completed', check if it requires user input
    if (execution.status === 'completed') {
      const execResults = execution.results?.execution || execution.results;
      const requiresInput = execResults?.requiresUserInput === true;
      const hasPendingInputs = Array.isArray(execResults?.pendingInputs) && 
                               execResults.pendingInputs.length > 0;
      
      // Not truly complete if it requires user input
      return !requiresInput && !hasPendingInputs;
    }
    
    // Other statuses are not complete
    return false;
  }
  ```

#### 1.3 Update Monitoring Loop
- **Change**: Replace line 397 check with `isExecutionTrulyComplete()`
- **New Logic**:
  ```typescript
  // Check if user input is required FIRST (even if status is 'completed')
  const inputCheck = await checkForUserInputRequired(executionId);
  
  if (inputCheck.requiresInput && inputCheck.pendingInputs?.length > 0) {
    // Handle user input (existing logic)
    // ...
    continue; // Don't break, continue monitoring
  }
  
  // Only break if execution is truly complete (no user input needed)
  if (isExecutionTrulyComplete(execution)) {
    break;
  }
  ```

---

### Phase 2: Enhance User Input Detection
**Priority: HIGH**

#### 2.1 Improve `checkForUserInputRequired()` Function
- **File**: `orchestrator-server/src/utils/testRunner.ts`
- **Location**: Lines 61-121
- **Enhancements**:
  1. Check execution.results.execution.requiresUserInput FIRST (already done)
  2. Check task status via MCP even if execution status is 'completed'
  3. Add fallback to check execution.pendingInputs (top-level field)
  4. Return more detailed information about input requirements

#### 2.2 Add Real-Time Task Status Check
- **Enhancement**: When execution status is 'completed', still check task status via MCP
- **Logic**: Task might be 'paused' even if execution is 'completed'
- **Implementation**:
  ```typescript
  // Always check task status if taskId exists, regardless of execution status
  if (execution.taskId) {
    const taskResult = await callMcpTool(...);
    // Check if task is paused with pending inputs
    // This catches cases where execution is 'completed' but task is still paused
  }
  ```

#### 2.3 Add Execution-Level Pending Inputs Check
- **Enhancement**: Check `execution.pendingInputs` (top-level field) as fallback
- **Reason**: Some executions might store pending inputs at top level

---

### Phase 3: Improve User Input Resolution
**Priority: MEDIUM**

#### 3.1 Enhance Field Matching Logic
- **File**: `orchestrator-server/src/utils/testRunner.ts`
- **Location**: Lines 161-251 (`resolveUserInputs` function)
- **Improvements**:
  1. Add fuzzy matching for field names (e.g., "facilityId" matches "facility_id")
  2. Add case-insensitive matching
  3. Add partial field name matching
  4. Better logging of matching attempts

#### 3.2 Add Field Name Normalization
- **Purpose**: Normalize field names for better matching
- **Examples**:
  - "facilityId" → ["facilityId", "facility_id", "facility-id"]
  - "selected_wastetypes" → ["selected_wastetypes", "selectedWastetypes", "selected-wastetypes"]

#### 3.3 Improve Error Handling
- **Enhancement**: If no matching inputs found, log detailed mismatch information
- **Purpose**: Help users understand why inputs weren't provided

---

### Phase 4: Add Execution Status State Machine
**Priority: MEDIUM**

#### 4.1 Define Execution States
- **States**:
  - `executing` - Normal execution
  - `paused` - Waiting for user input
  - `completed` - Successfully completed (no pending inputs)
  - `completed_with_inputs` - Completed but had user inputs (for tracking)
  - `failed` - Execution failed

#### 4.2 Update Orchestrator Pipeline
- **File**: `orchestrator-server/src/utils/orchestratorPipeline.ts`
- **Location**: Lines 623-631
- **Change**: Use `'paused'` status instead of `'completed'` when user input is required
- **Alternative**: Add new status `'completed_with_inputs'` or keep `'completed'` but ensure test runner handles it

#### 4.3 Update Test Runner to Handle New States
- **Change**: Recognize `'paused'` status as requiring user input
- **Change**: Recognize `'completed'` with `requiresUserInput: true` as needing input

---

### Phase 5: Add Comprehensive Logging
**Priority: LOW**

#### 5.1 Add Detailed Logging Points
- **Locations**:
  1. When execution status changes
  2. When user input is detected as required
  3. When user inputs are resolved/matched
  4. When user inputs are provided
  5. When execution continues after input provision
  6. When execution truly completes

#### 5.2 Add Debug Mode
- **Feature**: Enable verbose logging for test executions
- **Purpose**: Help diagnose user input handling issues

---

### Phase 6: Add Retry Logic
**Priority: LOW**

#### 6.1 Add Retry for User Input Provision
- **Feature**: If providing user inputs fails, retry up to N times
- **Configuration**: Make retry count configurable

#### 6.2 Add Backoff Strategy
- **Feature**: Exponential backoff between retries
- **Purpose**: Handle transient failures

---

## Implementation Order

### Step 1: Critical Fix (Phase 1)
**Time Estimate**: 1-2 hours
**Impact**: HIGH - Fixes the core issue

1. Implement `isExecutionTrulyComplete()` helper function
2. Reorder status and user input checks in monitoring loop
3. Test with existing "create inspection" test case

### Step 2: Enhanced Detection (Phase 2)
**Time Estimate**: 1-2 hours
**Impact**: HIGH - Improves reliability

1. Enhance `checkForUserInputRequired()` to check task status even when execution is 'completed'
2. Add fallback checks for pending inputs
3. Test with various execution states

### Step 3: Better Matching (Phase 3)
**Time Estimate**: 2-3 hours
**Impact**: MEDIUM - Improves user experience

1. Implement field name normalization
2. Add fuzzy matching
3. Improve error messages

### Step 4: State Management (Phase 4)
**Time Estimate**: 2-3 hours
**Impact**: MEDIUM - Long-term improvement

1. Update orchestrator pipeline to use better status
2. Update test runner to handle new states
3. Update models if needed

### Step 5: Logging & Retry (Phases 5 & 6)
**Time Estimate**: 1-2 hours
**Impact**: LOW - Nice to have

1. Add comprehensive logging
2. Add retry logic
3. Add configuration options

---

## Testing Strategy

### Test Cases

1. **Test Case 1: Execution with Matching User Inputs**
   - Create test prompt with userInputs matching execution requirements
   - Verify inputs are provided automatically
   - Verify execution continues after input provision

2. **Test Case 2: Execution with Partial Matching**
   - Create test prompt with some matching inputs
   - Verify matching inputs are provided
   - Verify execution continues

3. **Test Case 3: Execution with No Matching Inputs**
   - Create test prompt with no matching inputs
   - Verify execution times out gracefully
   - Verify proper error logging

4. **Test Case 4: Execution with Multiple Input Rounds**
   - Create execution requiring multiple rounds of user input
   - Verify all rounds are handled
   - Verify execution completes successfully

5. **Test Case 5: Execution Status Edge Cases**
   - Test with status 'completed' but requiresUserInput: true
   - Test with status 'paused'
   - Test with status 'failed'
   - Verify correct handling of each

---

## Success Criteria

### Must Have (MVP)
- ✅ User inputs are detected even when execution status is 'completed'
- ✅ User inputs are provided automatically when matching inputs exist
- ✅ Execution continues after user input provision
- ✅ Test executions complete successfully with user inputs

### Should Have
- ✅ Better field name matching (fuzzy, case-insensitive)
- ✅ Comprehensive logging
- ✅ Better error messages

### Nice to Have
- ✅ Retry logic for failed input provision
- ✅ Execution state machine improvements
- ✅ Debug mode

---

## Risk Assessment

### Low Risk
- Phase 1 (Status Check Logic) - Isolated change, easy to test
- Phase 2 (Enhanced Detection) - Additive changes, backward compatible

### Medium Risk
- Phase 3 (Field Matching) - Could affect existing tests, needs careful testing
- Phase 4 (State Management) - Requires changes to orchestrator pipeline

### High Risk
- None identified - Changes are mostly additive and isolated

---

## Rollback Plan

### If Issues Arise
1. Revert Phase 1 changes (restore original status check order)
2. Keep Phase 2 enhancements (they're additive)
3. Test with original logic but enhanced detection
4. Iterate on fixes

---

## Documentation Updates Needed

1. Update test execution documentation to explain user input handling
2. Add examples of test prompts with userInputs
3. Document field matching behavior
4. Add troubleshooting guide for user input issues

---

## Estimated Total Time

- **Phase 1 (Critical)**: 1-2 hours
- **Phase 2 (Enhanced)**: 1-2 hours
- **Phase 3 (Matching)**: 2-3 hours
- **Phase 4 (States)**: 2-3 hours
- **Phase 5 & 6 (Logging/Retry)**: 1-2 hours

**Total**: 7-12 hours

**Recommended**: Start with Phase 1 (Critical Fix) - this alone should resolve the immediate issue.

