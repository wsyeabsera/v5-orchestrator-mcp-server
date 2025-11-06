# Query Optimization

## Overview

Query Optimization transforms and improves user queries before they reach the orchestrator, applying learned optimizations, resolving ambiguities, and restructuring queries for better execution success rates. This ensures queries are in the best possible form for successful execution.

## Purpose

Query optimization enables the Conversational Server to:

- **Improve Success Rates**: Transform queries to match successful patterns
- **Resolve Ambiguities**: Clarify unclear queries through transformation
- **Apply Learned Optimizations**: Use historical data to optimize queries
- **Normalize Structure**: Standardize query format for better processing
- **Suggest Improvements**: Recommend better query formulations

## Optimization Types

### 1. Structural Optimization

**What**: Improve query structure and clarity

**Techniques**:
- Expand abbreviations
- Normalize terminology
- Clarify ambiguous phrases
- Restructure for clarity

**Example**:
- **Before**: "Create fac CWH-001 Chi"
- **After**: "Create facility CWH-001 in Chicago, IL"

### 2. Parameter Optimization

**What**: Optimize parameter values and formats

**Techniques**:
- Apply optimal parameter formats
- Use preferred value patterns
- Normalize parameter values
- Apply learned optimizations

**Example**:
- **Before**: "Create facility in Chicago"
- **After**: "Create facility in Chicago, IL" (applied format)

### 3. Sequence Optimization

**What**: Optimize multi-step query sequences

**Techniques**:
- Reorder steps for optimal execution
- Add missing intermediate steps
- Optimize dependency chains
- Apply proven sequences

**Example**:
- **Before**: "Create shipment, then create facility"
- **After**: "Create facility, then create shipment" (correct order)

### 4. Context Optimization

**What**: Add missing context for better execution

**Techniques**:
- Add conversation context
- Include relevant history
- Add implicit dependencies
- Include related entities

**Example**:
- **Before**: "Create shipment"
- **After**: "Create shipment for facility CWH-001 with contract CON-001" (added context)

### 5. Pattern Optimization

**What**: Transform queries to match successful patterns

**Techniques**:
- Match query to successful patterns
- Apply pattern-specific optimizations
- Use proven query structures
- Avoid known failure patterns

**Example**:
- **Before**: "Make a shipment" (matches failure pattern)
- **After**: "Create shipment for facility [facilityId] with contract [contractId]" (matches success pattern)

## Optimization Process

### Step 1: Query Analysis

Analyze query to identify optimization opportunities:

```mermaid
flowchart TD
    Query[User Query] --> Analyze[Analyze Query]
    Analyze --> Structure[Structural Issues?]
    Analyze --> Parameters[Parameter Issues?]
    Analyze --> Sequence[Sequence Issues?]
    Analyze --> Context[Context Issues?]
    Analyze --> Pattern[Pattern Issues?]
    
    Structure --> Optimize[Apply Optimizations]
    Parameters --> Optimize
    Sequence --> Optimize
    Context --> Optimize
    Pattern --> Optimize
    
    Optimize --> Optimized[Optimized Query]
```

### Step 2: Pattern Matching

Match query against known patterns:

- **Success Patterns**: Queries that succeeded
- **Failure Patterns**: Queries that failed
- **Optimal Patterns**: Queries with best performance

### Step 3: Transformation

Apply transformations based on:

- **Pattern Recommendations**: Use successful pattern structure
- **Learned Optimizations**: Apply historical optimizations
- **Best Practices**: Apply general best practices
- **User Preferences**: Apply user-specific optimizations

### Step 4: Validation

Validate optimized query:

- **Structure Validation**: Ensure structure is correct
- **Parameter Validation**: Ensure parameters are valid
- **Context Validation**: Ensure context is complete
- **Pattern Validation**: Ensure pattern match is correct

## Optimization Techniques

### Technique 1: Abbreviation Expansion

**What**: Expand abbreviations to full terms

**Examples**:
- "fac" → "facility"
- "ship" → "shipment"
- "cont" → "contract"
- "Chi" → "Chicago"

**Confidence**: High (90%+) when pattern matches

### Technique 2: Terminology Normalization

**What**: Normalize terminology to standard terms

**Examples**:
- "make" → "create"
- "add" → "create"
- "new" → "create"
- "update" → "update" (already normalized)

**Confidence**: High (85%+) when context clear

### Technique 3: Format Standardization

**What**: Standardize parameter formats

**Examples**:
- "Chicago" → "Chicago, IL" (location format)
- "CWH001" → "CWH-001" (code format)
- "2025/01/15" → "2025-01-15T00:00:00Z" (date format)

**Confidence**: Medium-High (70-90%) based on patterns

### Technique 4: Reference Resolution

**What**: Resolve ambiguous references

**Examples**:
- "that facility" → "facility CWH-001" (from context)
- "it" → "facility CWH-001" (from previous mention)
- "the shipment" → "shipment SH-123" (from context)

**Confidence**: Variable (50-95%) based on context strength

### Technique 5: Dependency Addition

**What**: Add missing dependencies

**Examples**:
- "Create shipment" → "Create shipment for facility [facilityId] with contract [contractId]"
- "Create contract" → "Create contract for facility [facilityId]"

**Confidence**: Medium (60-80%) when dependencies are clear

### Technique 6: Sequence Reordering

**What**: Reorder steps for optimal execution

**Examples**:
- "Create shipment, create facility" → "Create facility, create shipment"
- "Update facility, verify it" → "Update facility, then verify it"

**Confidence**: High (85%+) when dependencies clear

## Learned Optimizations

### Optimization Learning

The system learns optimizations from:

- **Successful Executions**: What worked well
- **Failed Executions**: What didn't work, how to fix
- **Performance Data**: Which optimizations improve performance
- **User Corrections**: What users corrected, how

### Optimization Storage

Optimizations are stored as:

- **Transformation Rules**: Rules for transforming queries
- **Pattern Mappings**: Maps query patterns to optimal forms
- **Parameter Optimizations**: Optimal parameter formats
- **Sequence Optimizations**: Optimal step sequences

### Optimization Application

When applying optimizations:

1. **Match Query**: Find matching optimization rules
2. **Calculate Confidence**: Determine optimization confidence
3. **Apply if High Confidence**: Apply if confidence >70%
4. **Preview if Medium**: Show preview if confidence 50-70%
5. **Skip if Low**: Skip if confidence <50%

## Optimization Examples

### Example 1: Abbreviation Expansion

**Original Query**: "Create fac CWH-001 Chi"

**Optimization Process**:
1. Detect abbreviations: "fac", "Chi"
2. Match patterns: "fac" → "facility" (95% confidence)
3. Match patterns: "Chi" → "Chicago" (90% confidence)
4. Apply format: "Chicago" → "Chicago, IL" (85% confidence)

**Optimized Query**: "Create facility CWH-001 in Chicago, IL"

**Confidence**: 90% (high confidence in all transformations)

### Example 2: Pattern Matching

**Original Query**: "Make a shipment"

**Optimization Process**:
1. Match pattern: "make_*" → matches failure pattern (80% failure rate)
2. Find success pattern: "create_shipment_for_facility_*_with_contract_*" (90% success rate)
3. Transform: "Make a shipment" → "Create shipment for facility [facilityId] with contract [contractId]"
4. Request missing: Ask for facilityId and contractId

**Optimized Query**: "Create shipment for facility [facilityId] with contract [contractId]"

**Confidence**: 85% (strong pattern match)

### Example 3: Sequence Reordering

**Original Query**: "Create shipment for CWH-001, create facility CWH-001"

**Optimization Process**:
1. Detect dependency: Shipment requires facility
2. Identify issue: Facility created after shipment (wrong order)
3. Reorder: Create facility first, then shipment
4. Optimize: "Create facility CWH-001, then create shipment for facility CWH-001"

**Optimized Query**: "Create facility CWH-001, then create shipment for facility CWH-001"

**Confidence**: 95% (clear dependency)

### Example 4: Context Addition

**Original Query**: "Update it"

**Optimization Process**:
1. Detect ambiguity: "it" is ambiguous
2. Check context: Last mentioned entity was "facility CWH-001"
3. Resolve: "it" → "facility CWH-001"
4. Optimize: "Update facility CWH-001"

**Optimized Query**: "Update facility CWH-001"

**Confidence**: 80% (strong context match)

## Optimization Confidence

### Confidence Factors

1. **Pattern Match Strength**: How well query matches optimization pattern
2. **Historical Success**: How often optimization improved outcomes
3. **Context Clarity**: How clear the context is
4. **Transformation Certainty**: How certain the transformation is

### Confidence Thresholds

- **High (70%+)**: Apply optimization automatically
- **Medium (50-69%)**: Show optimization preview, ask for approval
- **Low (<50%)**: Skip optimization, use original query

## Optimization Validation

### Pre-Optimization Validation

Before applying optimization:

1. **Validate Transformation**: Ensure transformation is valid
2. **Check Context**: Verify context supports optimization
3. **Calculate Confidence**: Determine optimization confidence
4. **Compare Options**: Compare original vs. optimized

### Post-Optimization Validation

After applying optimization:

1. **Validate Structure**: Ensure optimized query structure is valid
2. **Validate Parameters**: Ensure parameters are correct
3. **Validate Context**: Ensure context is complete
4. **Validate Pattern**: Ensure pattern match is correct

## Benefits

### Success Rate Improvement
- Optimized queries have higher success rates
- Pattern matching prevents known failures
- Learned optimizations improve outcomes

### User Experience
- Queries work better with less user effort
- Automatic optimization reduces user input
- Better query structure improves clarity

### System Efficiency
- Optimized queries execute faster
- Better structure reduces processing time
- Pattern matching enables fast-tracking

### Continuous Improvement
- Learn from optimizations
- Improve optimization rules
- Refine pattern matching
- Enhance transformation accuracy

