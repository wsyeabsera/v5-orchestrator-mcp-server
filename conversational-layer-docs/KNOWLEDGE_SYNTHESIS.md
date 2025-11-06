# Knowledge Synthesis

## Overview

Knowledge Synthesis is the process of combining, reconciling, and prioritizing knowledge from multiple sources to create actionable insights for query validation, enrichment, and error prevention. The Conversational Server queries knowledge from orchestrator, agents, and basis servers, then synthesizes it into coherent, prioritized recommendations.

## Purpose

Knowledge synthesis enables the Conversational Server to:

- **Combine Multiple Sources**: Integrate knowledge from orchestrator, agents, and basis servers
- **Resolve Conflicts**: Handle conflicting information from different sources
- **Prioritize Knowledge**: Rank knowledge by reliability and relevance
- **Create Insights**: Synthesize raw knowledge into actionable recommendations
- **Make Decisions**: Use synthesized knowledge for validation and enrichment decisions

## Knowledge Sources

### Source 1: Orchestrator Server
- Execution patterns
- Execution memories
- Performance metrics
- Confidence scores
- Similar executions

### Source 2: Agents Server
- Tool performance
- Agent insights
- Memory patterns
- User preferences
- Task similarity

### Source 3: Basis Server
- Data existence
- Entity relationships
- Data consistency
- Prerequisite validation

### Source 4: Pinecone (Vector DB)
- Semantic search results
- Similar execution embeddings
- Parameter memory
- Task embeddings

## Synthesis Process

### Step 1: Knowledge Collection

```mermaid
sequenceDiagram
    participant Conv as Conversational Server
    participant Orch as Orchestrator
    participant Agents as Agents Server
    participant Basis as Basis Server
    participant Pinecone as Pinecone
    
    Note over Conv: Parallel Knowledge Queries
    
    par Query Orchestrator
        Conv->>Orch: Get Execution Patterns
        Orch-->>Conv: Patterns
        Conv->>Orch: Get Execution Memories
        Orch-->>Conv: Memories
    and Query Agents
        Conv->>Agents: Get Tool Performance
        Agents-->>Conv: Performance
        Conv->>Agents: Get Agent Insights
        Agents-->>Conv: Insights
        Conv->>Agents: Get User Preferences
        Agents-->>Conv: Preferences
    and Query Basis
        Conv->>Basis: Validate Prerequisites
        Basis-->>Conv: Validation Results
    and Vector Search
        Conv->>Pinecone: Semantic Search
        Pinecone-->>Conv: Similar Executions
    end
    
    Note over Conv: Synthesize All Knowledge
```

### Step 2: Knowledge Reconciliation

When knowledge from different sources conflicts, reconcile:

#### Conflict Resolution Strategies

**Strategy 1: Recency Priority**
- Prefer more recent knowledge
- Use timestamps to determine recency
- Apply to: Tool performance, user preferences

**Strategy 2: Reliability Priority**
- Prefer knowledge from more reliable sources
- Rank sources by historical accuracy
- Apply to: Execution patterns, agent insights

**Strategy 3: Evidence Strength**
- Prefer knowledge with stronger evidence
- Consider confidence scores, usage counts
- Apply to: Memory patterns, insights

**Strategy 4: Consensus**
- Use majority agreement when possible
- Weight by source reliability
- Apply to: Parameter recommendations

### Step 3: Knowledge Prioritization

Rank knowledge by:

1. **Relevance**: How relevant to current query
2. **Reliability**: Historical accuracy and confidence
3. **Recency**: How recent the knowledge is
4. **Evidence Strength**: Quality and quantity of evidence
5. **Success Rate**: Historical success when applied

### Step 4: Insight Generation

Transform prioritized knowledge into actionable insights:

- **Validation Rules**: What to validate based on patterns
- **Enrichment Suggestions**: What to enrich and how
- **Error Predictions**: What errors to anticipate
- **Prerequisite Checks**: What to verify before execution

## Synthesis Patterns

### Pattern 1: Pattern-Based Synthesis

**When**: Strong pattern matches exist

**Process**:
1. Find matching execution patterns
2. Extract common characteristics
3. Identify success factors
4. Synthesize into validation/enrichment rules

**Example**:
- Pattern: "create_shipment_without_contract" (80% failure)
- Insight: "Always require contractId for shipment creation"
- Action: Validate contractId is present

### Pattern 2: Performance-Based Synthesis

**When**: Tool performance data is available

**Process**:
1. Query tool performance metrics
2. Identify common errors
3. Extract optimal parameter patterns
4. Synthesize into recommendations

**Example**:
- Tool: `create_facility`
- Common error: Missing location (45 occurrences, 9%)
- Optimal pattern: "City, State" format
- Action: Validate location format, suggest "City, State"

### Pattern 3: Insight-Based Synthesis

**When**: Agent insights are available

**Process**:
1. Query relevant agent insights
2. Filter by context and conditions
3. Prioritize by confidence and validation
4. Synthesize into rules

**Example**:
- Insight: "Always verify facility exists before creating shipment"
- Context: shipment_creation
- Confidence: 95%
- Action: Verify facility exists before proceeding

### Pattern 4: Preference-Based Synthesis

**When**: User preferences exist

**Process**:
1. Query user preferences
2. Match to current query context
3. Apply preferences with confidence weighting
4. Synthesize into enrichment suggestions

**Example**:
- Preference: Location format "City, State"
- Context: facility_creation
- Usage count: 15
- Action: Enrich location to "City, State" format

### Pattern 5: Multi-Source Synthesis

**When**: Knowledge from multiple sources

**Process**:
1. Collect knowledge from all sources
2. Identify agreements and conflicts
3. Resolve conflicts using strategies
4. Synthesize unified recommendations

**Example**:
- Orchestrator: Pattern shows 80% failure without contractId
- Agents: Tool performance shows contractId required
- Basis: Contract exists validation needed
- **Synthesized**: Validate contractId exists and is valid

## Conflict Resolution

### Conflict Types

#### Type 1: Contradictory Recommendations
**Example**:
- Source A: "Use format 'City, State'"
- Source B: "Use format 'City'"

**Resolution**:
- Check recency (prefer recent)
- Check reliability (prefer reliable source)
- Check evidence strength (prefer stronger evidence)
- Use consensus if available

#### Type 2: Conflicting Patterns
**Example**:
- Pattern A: Success rate 90% with approach X
- Pattern B: Success rate 85% with approach Y

**Resolution**:
- Prefer higher success rate
- Consider context match quality
- Use confidence scores
- Apply both with priority

#### Type 3: Missing vs. Present Data
**Example**:
- Source A: Parameter not required
- Source B: Parameter required

**Resolution**:
- Prefer source with stronger evidence
- Check schema requirements
- Use conservative approach (require if uncertain)
- Request clarification

### Resolution Strategies

```mermaid
flowchart TD
    Conflict[Knowledge Conflict] --> CheckRecency{Check<br/>Recency}
    CheckRecency -->|Recent Wins| UseRecent[Use Recent Knowledge]
    CheckRecency -->|Equal| CheckReliability{Check<br/>Reliability}
    CheckReliability -->|Reliable Wins| UseReliable[Use Reliable Source]
    CheckReliability -->|Equal| CheckEvidence{Check<br/>Evidence}
    CheckEvidence -->|Strong Wins| UseStrong[Use Strong Evidence]
    CheckEvidence -->|Equal| UseConservative[Use Conservative Approach]
```

## Prioritization Algorithm

### Priority Calculation

```typescript
priority = (
  relevance * 0.3 +
  reliability * 0.25 +
  recency * 0.15 +
  evidenceStrength * 0.2 +
  successRate * 0.1
)
```

### Relevance Scoring

- **Exact Match**: 100
- **Strong Match**: 80-99
- **Moderate Match**: 50-79
- **Weak Match**: 20-49
- **No Match**: 0-19

### Reliability Scoring

- **Validated Insight**: 100
- **High Confidence (>80)**: 80-99
- **Medium Confidence (50-80)**: 50-79
- **Low Confidence (<50)**: 20-49
- **Unvalidated**: 0-19

## Synthesis Output

### Synthesized Insights Structure

```json
{
  "validationRules": [
    {
      "rule": "Require contractId for shipment creation",
      "priority": 95,
      "sources": ["execution_pattern", "tool_performance", "agent_insight"],
      "confidence": 92
    }
  ],
  "enrichmentSuggestions": [
    {
      "parameter": "location",
      "suggestedValue": "Chicago, IL",
      "priority": 88,
      "sources": ["user_preference", "parameter_memory"],
      "confidence": 85
    }
  ],
  "errorPredictions": [
    {
      "error": "Missing contractId",
      "likelihood": 80,
      "priority": 90,
      "sources": ["execution_pattern", "tool_performance"],
      "confidence": 88
    }
  ],
  "prerequisiteChecks": [
    {
      "check": "Verify facility exists",
      "priority": 95,
      "sources": ["agent_insight", "execution_pattern"],
      "confidence": 90
    }
  ]
}
```

## Examples

### Example 1: Simple Synthesis

**Query**: "Create facility in Chicago"

**Knowledge Collected**:
- Tool performance: Location format "City, State" optimal (90% success)
- User preference: "Chicago, IL" format (15 uses)
- Parameter memory: "City, State" format (85% success rate)

**Synthesis**:
- **Agreement**: All sources agree on "City, State" format
- **Priority**: High (all sources align)
- **Confidence**: 90
- **Action**: Enrich location to "Chicago, IL"

### Example 2: Conflict Resolution

**Query**: "Create shipment for facility CWH-001"

**Knowledge Collected**:
- Execution pattern: 80% failure without contractId
- Tool performance: contractId required (100% of failures)
- Agent insight: "Always verify facility exists" (95% confidence)
- Basis server: Facility CWH-001 exists

**Synthesis**:
- **Conflict**: None (all sources agree)
- **Priority**: Very High (all sources critical)
- **Confidence**: 95
- **Actions**:
  1. Verify facility exists ✅ (done)
  2. Require contractId (validate)
  3. Warn if contractId missing

### Example 3: Multi-Source Synthesis

**Query**: "Create shipment"

**Knowledge Collected**:
- Execution patterns: Missing facilityId (60% of failures)
- Tool performance: facilityId required, contractId required
- Agent insights: Verify facility exists, verify contract exists
- User preferences: Default facility "CWH-001" (5 uses)
- Basis server: Facility CWH-001 exists, Contract CON-001 exists

**Synthesis**:
- **Missing Parameters**: facilityId, contractId, source
- **Resolvable**: facilityId from user preference (medium confidence)
- **Must Ask**: contractId, source
- **Can Verify**: Facility exists ✅, Contract exists ✅
- **Actions**:
  1. Enrich facilityId: "CWH-001" (confidence: 65)
  2. Ask user: contractId, source
  3. Verify prerequisites when provided

## Benefits

### Comprehensive Understanding
- Combines knowledge from all sources
- Creates complete picture of query requirements
- Identifies all potential issues

### Conflict Resolution
- Handles conflicting information intelligently
- Uses best available knowledge
- Applies appropriate resolution strategies

### Prioritized Actions
- Ranks recommendations by importance
- Focuses on high-priority validations
- Optimizes resource usage

### Actionable Insights
- Transforms raw knowledge into rules
- Provides clear recommendations
- Enables automated decision-making

