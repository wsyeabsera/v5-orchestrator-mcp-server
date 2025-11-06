# Query Classification System

## Overview

The Query Classification System analyzes user queries to categorize them by type, assess complexity, and route them to optimal configurations. This enables the Conversational Server to apply category-specific validation rules, enrichment strategies, and error prevention measures.

## Purpose

Query classification serves multiple critical functions:

- **Category Identification**: Determine query type (analytical, creative, procedural, etc.)
- **Complexity Assessment**: Evaluate query complexity (simple, medium, complex)
- **Optimal Routing**: Route queries to best-performing configurations
- **Pattern Matching**: Match queries against known successful patterns
- **Validation Strategy**: Select appropriate validation approach based on category

## Classification Categories

### Category Types

The system classifies queries into six main categories:

#### 1. Analytical
**Characteristics**:
- Queries that analyze, compare, or evaluate data
- Often involve aggregation, filtering, or reporting
- Require data retrieval and analysis

**Examples**:
- "Show me all facilities in Chicago"
- "What's the average shipment duration?"
- "Compare contamination levels across facilities"

**Validation Strategy**:
- Focus on data existence validation
- Verify filter parameters
- Ensure aggregation fields are valid

#### 2. Creative
**Characteristics**:
- Queries requiring creative or generative responses
- May involve content generation or ideation
- Less structured, more open-ended

**Examples**:
- "Suggest inspection questions for facility CWH-001"
- "Generate a risk assessment report"
- "Create a compliance checklist"

**Validation Strategy**:
- Validate input context (facility exists, etc.)
- Check prerequisites for generation
- Verify required context is available

#### 3. Procedural
**Characteristics**:
- Step-by-step operations or workflows
- Multi-step processes with dependencies
- Sequential actions with clear order

**Examples**:
- "Create a facility, then create a contract for it"
- "Create shipment and record inspection"
- "Update facility and verify it was updated"

**Validation Strategy**:
- Validate all steps in sequence
- Check dependencies between steps
- Verify prerequisites for each step
- Ensure step order is logical

#### 4. Debugging
**Characteristics**:
- Queries that investigate issues or errors
- Troubleshooting or diagnostic operations
- Error analysis and resolution

**Examples**:
- "Why did shipment creation fail?"
- "Check facility CWH-001 for issues"
- "Analyze errors in recent executions"

**Validation Strategy**:
- Validate error context exists
- Check if entities referenced in errors exist
- Verify diagnostic data is available

#### 5. Generation
**Characteristics**:
- Queries that create new entities or content
- Creation operations (CRUD create)
- Content or data generation

**Examples**:
- "Create a new facility"
- "Generate a facility report"
- "Create a shipment record"

**Validation Strategy**:
- Validate all required creation parameters
- Check for duplicate constraints
- Verify prerequisites exist
- Validate parameter formats

#### 6. Other
**Characteristics**:
- Queries that don't fit other categories
- Unclear or ambiguous queries
- Mixed or complex queries

**Validation Strategy**:
- Apply general validation rules
- Use conservative validation approach
- Request clarification more frequently

## Complexity Assessment

### Complexity Levels

#### Simple
**Characteristics**:
- Single action or operation
- No dependencies
- Clear, unambiguous intent
- Minimal parameters required

**Examples**:
- "List all facilities"
- "Get facility CWH-001"
- "Delete shipment SH-123"

**Processing Approach**:
- Fast-track validation
- Minimal enrichment needed
- Direct execution path
- Low error risk

#### Medium
**Characteristics**:
- Multiple related operations
- Some dependencies
- Moderate parameter requirements
- Clear intent with some ambiguity

**Examples**:
- "Create facility in Chicago with code CWH-001"
- "Update shipment SH-123 with new source"
- "List facilities in Chicago"

**Processing Approach**:
- Standard validation process
- Moderate enrichment
- Standard execution path
- Medium error risk

#### Complex
**Characteristics**:
- Multi-step workflows
- Complex dependencies
- Many parameters required
- Ambiguous or unclear intent

**Examples**:
- "Create facility, create contract for it, then create shipment"
- "Analyze all shipments for facilities in Chicago and generate risk report"
- "Update facility and all related shipments"

**Processing Approach**:
- Comprehensive validation
- Extensive enrichment
- Careful dependency checking
- High error risk - extra validation

## How Classification Works

### Classification Process

```mermaid
flowchart TD
    Start[User Query] --> Embed[Generate Query Embedding]
    Embed --> Search[Search Similar Queries]
    Search --> Analyze[Analyze Patterns]
    Analyze --> Classify[Classify with LLM]
    Classify --> Assess[Assess Complexity]
    Assess --> Route[Route to Optimal Config]
    Route --> Apply[Apply Category-Specific Rules]
    
    style Classify fill:#667eea
    style Assess fill:#4ecdc4
    style Route fill:#f9ca24
```

### Step 1: Find Similar Queries
- Generate vector embedding of user query
- Search Pinecone for similar past queries
- Retrieve top 10-20 similar queries
- Analyze their classifications and outcomes

### Step 2: Pattern Analysis
- Extract common patterns from similar queries
- Identify category distribution
- Calculate success rates per category
- Determine typical complexity

### Step 3: LLM Classification
- Use LLM to classify query based on:
  - Query content and structure
  - Patterns from similar queries
  - Historical classification data
- Generate category, complexity, and confidence

### Step 4: Optimal Config Selection
- Query orchestrator for optimal configs per category
- Select best-performing configuration
- Apply category-specific settings
- Route to appropriate validation strategy

## Classification Confidence

### Confidence Scoring

Confidence scores (0-100) indicate how certain the classification is:

- **90-100**: Very high confidence, clear category match
- **70-89**: High confidence, strong category indicators
- **50-69**: Medium confidence, some ambiguity
- **30-49**: Low confidence, unclear category
- **0-29**: Very low confidence, requires clarification

### Confidence Factors

1. **Pattern Match Strength**: How well query matches known patterns
2. **Similar Query Agreement**: Consistency of similar queries' categories
3. **Query Clarity**: How clear and unambiguous the query is
4. **Historical Accuracy**: How accurate past classifications were for similar queries

### Using Confidence Scores

- **High Confidence (70+)**: Apply category-specific rules directly
- **Medium Confidence (50-69)**: Apply rules with fallback to general validation
- **Low Confidence (<50)**: Use general validation, request clarification

## Category-Specific Validation Rules

### Analytical Queries
- Validate filter parameters exist
- Check aggregation fields are valid
- Verify data sources are accessible
- Ensure query scope is reasonable

### Creative Queries
- Validate input context exists
- Check prerequisites for generation
- Verify required context is available
- Ensure generation parameters are valid

### Procedural Queries
- Validate all steps in sequence
- Check dependencies between steps
- Verify prerequisites for each step
- Ensure step order is logical

### Generation Queries
- Validate all required creation parameters
- Check for duplicate constraints
- Verify prerequisites exist
- Validate parameter formats and types

## Integration with Other Concepts

### Query Classification + Error Anticipation
- Use category to select relevant failure patterns
- Apply category-specific error predictions
- Route to appropriate prevention strategies

### Query Classification + Input Enrichment
- Use category to select enrichment strategy
- Apply category-specific parameter inference
- Use category patterns for missing data

### Query Classification + Fulfillment Verification
- Use category to determine verification scope
- Apply category-specific prerequisite checks
- Route to appropriate validation depth

## Learning and Improvement

### Continuous Learning
- Track classification accuracy
- Learn from misclassifications
- Update patterns based on outcomes
- Improve confidence scoring

### Pattern Evolution
- New patterns emerge from executions
- Categories may split or merge
- Complexity assessment refines over time
- Optimal configs improve with data

## Example Classification Flow

### Example 1: Simple Procedural Query

**Query**: "Create facility CWH-001 in Chicago"

**Classification Process**:
1. **Similar Queries Found**: 15 similar facility creation queries
2. **Pattern Analysis**: 95% classified as "generation", 90% success rate
3. **LLM Classification**: 
   - Category: `generation`
   - Complexity: `simple`
   - Confidence: `92%`
4. **Optimal Config**: Generation config with fast validation
5. **Applied Rules**: Generation validation rules, minimal enrichment

**Result**: Fast-tracked with high confidence

### Example 2: Complex Procedural Query

**Query**: "Create facility, create contract for it, then create shipment"

**Classification Process**:
1. **Similar Queries Found**: 8 similar multi-step queries
2. **Pattern Analysis**: 70% classified as "procedural", 65% success rate
3. **LLM Classification**:
   - Category: `procedural`
   - Complexity: `complex`
   - Confidence: `78%`
4. **Optimal Config**: Procedural config with comprehensive validation
5. **Applied Rules**: Procedural validation rules, extensive dependency checking

**Result**: Comprehensive validation with dependency verification

### Example 3: Ambiguous Query

**Query**: "Update that thing"

**Classification Process**:
1. **Similar Queries Found**: 3 similar queries (low similarity)
2. **Pattern Analysis**: Mixed categories, unclear pattern
3. **LLM Classification**:
   - Category: `other`
   - Complexity: `medium`
   - Confidence: `25%`
4. **Optimal Config**: General config with clarification required
5. **Applied Rules**: General validation, clarification requested

**Result**: Low confidence triggers clarification request

## Benefits

### Accuracy Improvement
- Category-specific validation catches more errors
- Complexity-based processing optimizes resource usage
- Pattern matching prevents known failure modes

### Performance Optimization
- Simple queries fast-tracked
- Complex queries get comprehensive validation
- Optimal configs improve execution success

### User Experience
- Faster processing for simple queries
- Better error prevention for complex queries
- More accurate validation overall

