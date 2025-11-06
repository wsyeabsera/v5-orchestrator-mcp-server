# Knowledge Sources

## Overview

The Conversational Server leverages vast amounts of accumulated knowledge from three layers of the system to make intelligent pre-processing decisions. This knowledge includes execution patterns, tool performance metrics, learned insights, user preferences, and vector embeddings.

## Knowledge Architecture

```mermaid
graph TB
    Conv[Conversational Server]
    
    Conv -->|Execution History| Orch[Orchestrator Server<br/>Knowledge]
    Conv -->|Tool Intelligence| Agents[Agents Server<br/>Knowledge]
    Conv -->|Data Context| Basis[Basis Server<br/>Knowledge]
    Conv -->|Semantic Search| Pinecone[Pinecone<br/>Vector Embeddings]
    
    Orch -->|Stores| ExecPatterns[Execution Patterns]
    Orch -->|Stores| ExecMemories[Execution Memories]
    Orch -->|Stores| ExecHistory[Execution History]
    Orch -->|Stores| PerfMetrics[Performance Metrics]
    
    Agents -->|Stores| ToolPerf[Tool Performance]
    Agents -->|Stores| AgentInsights[Agent Insights]
    Agents -->|Stores| MemPatterns[Memory Patterns]
    Agents -->|Stores| UserPrefs[User Preferences]
    
    Basis -->|Stores| RawData[Raw Data<br/>Facilities, Contracts, etc.]
    
    Pinecone -->|Stores| ExecEmbeddings[Execution Embeddings]
    Pinecone -->|Stores| TaskEmbeddings[Task Embeddings]
    Pinecone -->|Stores| ParamMemory[Parameter Memory]
    
    style Conv fill:#667eea
```

## Knowledge from Orchestrator MCP Server

### 1. Execution Patterns

**What**: Patterns extracted from execution history showing success/failure characteristics

**Structure**:
- Query patterns (e.g., "create_*_for_facility")
- Query categories (analytical, creative, procedural)
- Orchestrator configurations
- Common phases and typical latency
- Success rates and confidence levels

**Use Cases**:
- Predict likely failure points for similar queries
- Identify optimal configurations for query types
- Understand typical execution characteristics
- Apply pattern-specific validation rules

**Example**:
```json
{
  "name": "facility_creation_pattern",
  "patternType": "success",
  "characteristics": {
    "queryPattern": "create_facility_*",
    "successRate": 0.95,
    "typicalLatency": 2300,
    "commonPhases": ["thought", "plan", "execute"]
  },
  "statistics": {
    "occurrenceCount": 150,
    "successRate": 0.95,
    "averageConfidence": 0.88
  }
}
```

### 2. Execution Memories

**What**: Stored memories of successful executions, patterns, insights, and warnings

**Structure**:
- Title and description
- Original query and result
- Category (success, pattern, insight, warning)
- Performance metrics (success rate, effectiveness)
- Context (agent configs, orchestrator config, phase)
- Pinecone embedding for semantic search

**Use Cases**:
- Retrieve similar successful executions
- Apply proven approaches
- Learn from past failures
- Access high-confidence memories

**Example**:
```json
{
  "memoryId": "mem_123",
  "category": "success",
  "query": "Create facility CWH-001 in Chicago",
  "result": { "facilityId": "...", "status": "created" },
  "performance": {
    "successRate": 1.0,
    "effectiveness": 95,
    "usageCount": 45
  },
  "confidence": 90
}
```

### 3. Execution History

**What**: Complete records of all orchestrator executions

**Structure**:
- User queries and conversation history
- Thought, plan, execution, summary results
- Status, timestamps, metrics
- Classification (category, complexity, confidence)
- Error details and pending inputs

**Use Cases**:
- Find similar past executions
- Analyze failure modes
- Understand execution flow
- Track performance over time

### 4. Performance Metrics

**What**: Time-series performance data for executions

**Structure**:
- Execution metrics (status, latency per phase)
- Resource usage (token usage, API calls, cost)
- Quality metrics (completeness, relevance, accuracy)
- Confidence metrics per phase

**Use Cases**:
- Understand typical performance
- Identify performance regressions
- Compare against baselines
- Optimize query processing

### 5. Confidence Scores

**What**: Confidence levels from each execution phase

**Structure**:
- Phase-specific scores (thought, plan, execution, summary)
- Overall confidence score
- Reasoning for confidence levels
- Agent config used

**Use Cases**:
- Understand reliability of similar queries
- Flag low-confidence queries for extra validation
- Apply confidence-based enrichment strategies

## Knowledge from Agents MCP Server

### 1. Tool Performance

**What**: Comprehensive performance metrics for each tool

**Structure**:
- Execution statistics (total, success, failure, success rate)
- Average duration and retry counts
- Optimal contexts (when tool works best)
- Common errors (frequency, contexts, solutions)
- Parameter insights (optimal values, patterns, importance)
- Recommendations (warnings, optimizations, best practices)

**Use Cases**:
- Validate tool selection
- Predict required parameters
- Anticipate common errors
- Apply optimal parameter values

**Example**:
```json
{
  "toolName": "create_facility",
  "performance": {
    "totalExecutions": 500,
    "successCount": 475,
    "successRate": 0.95,
    "avgDuration": 120
  },
  "commonErrors": [
    {
      "error": "Missing required parameter: location",
      "frequency": 45,
      "percentage": 9,
      "solutions": ["Infer from context", "Ask user"]
    }
  ],
  "parameterInsights": [
    {
      "parameter": "shortCode",
      "optimalValue": "CITY-###",
      "importance": 0.9
    }
  ]
}
```

### 2. Agent Insights

**What**: Learned rules, optimizations, warnings, and best practices from agents

**Structure**:
- Insight type (rule, optimization, warning, pattern, best_practice)
- Human-readable insight
- Machine-readable rule (optional)
- Applies to (agents, contexts, conditions)
- Evidence (task IDs, descriptions)
- Confidence and validation status

**Use Cases**:
- Apply learned rules during validation
- Use optimizations for enrichment
- Heed warnings for error prevention
- Follow best practices

**Example**:
```json
{
  "insightId": "insight_456",
  "agentType": "planner",
  "insightType": "warning",
  "insight": "Always verify facility exists before creating shipment",
  "appliesTo": {
    "contexts": ["shipment_creation"],
    "conditions": { "requiresFacility": true }
  },
  "confidence": 0.95,
  "validated": true
}
```

### 3. Memory Patterns

**What**: Successful patterns for queries, plans, and tool sequences

**Structure**:
- Pattern type (query_pattern, plan_pattern, tool_sequence, error_pattern)
- Pattern definition (query, goal, steps, context)
- Success metrics (success rate, execution time, reliability)
- Evidence (task IDs, outcomes)
- Confidence and validation

**Use Cases**:
- Match query against known patterns
- Apply proven plan patterns
- Use successful tool sequences
- Avoid error patterns

**Example**:
```json
{
  "patternId": "pattern_789",
  "patternType": "query_pattern",
  "pattern": {
    "query": "create_*_for_facility_*",
    "steps": ["list_facilities", "create_*"]
  },
  "successMetrics": {
    "successRate": 0.92,
    "avgExecutionTime": 2500,
    "reliability": 0.88
  },
  "confidence": 0.9
}
```

### 4. User Preferences

**What**: User-specific preferences, defaults, and behavior patterns

**Structure**:
- Tool preferences (preferred tools for contexts)
- Parameter defaults (default values for parameters)
- Workflow preferences (preferred execution flows)
- Corrections history (what user corrected)
- Behavior patterns (frequent query patterns)

**Use Cases**:
- Personalize queries with user defaults
- Apply user's preferred tool selections
- Use corrected values for enrichment
- Understand user's typical patterns

**Example**:
```json
{
  "userContext": "user_123",
  "preferences": {
    "parameterDefaults": {
      "location": "Chicago, IL",
      "shortCodeFormat": "CITY-###"
    },
    "toolPreferences": {
      "create_facility": 0.9
    }
  },
  "corrections": [
    {
      "original": "Chicago",
      "corrected": "Chicago, IL",
      "context": "facility_location"
    }
  ]
}
```

### 5. Task Similarity

**What**: Similar past tasks with their execution outcomes

**Structure**:
- Original query and goal
- Plan ID and status
- Success metrics (execution time, steps completed)
- Similarity score

**Use Cases**:
- Find similar successful tasks
- Learn from similar failures
- Understand typical execution flow
- Extract parameter patterns

## Knowledge from Basis MCP Server

### 1. Raw Data Context

**What**: Actual data in the system (facilities, contracts, shipments, etc.)

**Structure**:
- Facilities with IDs, names, locations, codes
- Contracts with producer/debitor relationships
- Shipments with facility associations
- Inspections and contaminants

**Use Cases**:
- Validate entity existence
- Check prerequisites
- Verify data consistency
- Resolve references (e.g., shortCode → facilityId)

**Example**:
```json
{
  "facility": {
    "_id": "fac_123",
    "name": "Central Waste Hub",
    "shortCode": "CWH-001",
    "location": "Chicago, IL"
  }
}
```

## Knowledge from Pinecone (Vector Database)

### 1. Execution Embeddings

**What**: Vector embeddings of execution queries, thoughts, plans, summaries

**Structure**:
- Query embeddings (768 dimensions)
- Thought embeddings
- Plan embeddings
- Summary embeddings
- Combined embeddings
- Metadata (execution ID, status, confidence, quality)

**Use Cases**:
- Semantic search for similar executions
- Find relevant memories
- Discover patterns through clustering
- Retrieve contextually similar queries

### 2. Task Embeddings

**What**: Vector embeddings of task queries and goals

**Structure**:
- Task query embeddings
- Goal embeddings
- Metadata (task ID, status, success metrics)

**Use Cases**:
- Find similar tasks
- Understand task similarity
- Cluster related tasks
- Discover task patterns

### 3. Parameter Memory

**What**: Vector embeddings of parameter values and contexts

**Structure**:
- Parameter value embeddings
- Context embeddings
- Metadata (tool name, parameter name, success rate)

**Use Cases**:
- Find optimal parameter values
- Understand parameter patterns
- Infer missing parameters
- Learn from successful parameter usage

## How Knowledge is Queried and Used

### Query Flow

```mermaid
sequenceDiagram
    participant Conv as Conversational Server
    participant Orch as Orchestrator
    participant Agents as Agents Server
    participant Basis as Basis Server
    participant Pinecone as Pinecone
    
    Conv->>Pinecone: Semantic Search (Query Embedding)
    Pinecone-->>Conv: Similar Execution IDs
    
    Conv->>Orch: Get Execution Patterns
    Orch-->>Conv: Pattern Data
    
    Conv->>Agents: Get Tool Performance
    Agents-->>Conv: Performance Data
    
    Conv->>Agents: Get Agent Insights
    Agents-->>Conv: Insights
    
    Conv->>Basis: Validate Data Existence
    Basis-->>Conv: Validation Results
    
    Conv->>Conv: Synthesize Knowledge
    Conv->>Conv: Apply to Query
```

### Knowledge Application

1. **Validation**: Use tool performance to identify required parameters
2. **Enrichment**: Use user preferences and parameter memory to fill missing data
3. **Error Anticipation**: Use execution patterns and insights to predict failures
4. **Fulfillment**: Use basis server to verify prerequisites exist
5. **Refinement**: Use similar executions to suggest query improvements

## Knowledge Freshness

- **Real-time**: Basis server data (always current)
- **Near real-time**: Tool performance (updated after each execution)
- **Periodic**: Execution patterns (extracted daily/weekly)
- **On-demand**: Memories and insights (created after successful executions)

## Knowledge Volume

- **Orchestrator**: Thousands of execution records, hundreds of patterns
- **Agents**: Hundreds of tool performance records, thousands of tasks
- **Basis**: Raw data (facilities, contracts, shipments, etc.)
- **Pinecone**: Millions of vector embeddings for semantic search

## Knowledge Synthesis

The Conversational Server synthesizes knowledge from all sources into actionable insights. See [Knowledge Synthesis](./KNOWLEDGE_SYNTHESIS.md) for detailed information on:

- **Synthesis Process**: How knowledge from multiple sources is combined
- **Conflict Resolution**: How conflicts between sources are resolved
- **Prioritization**: How knowledge is ranked by reliability and relevance
- **Insight Generation**: How raw knowledge becomes actionable rules

### Synthesis Example

When processing a query, the system:

1. **Queries All Sources**: Orchestrator patterns, agents performance, basis data, Pinecone embeddings
2. **Identifies Agreements**: Finds where sources agree (high confidence)
3. **Resolves Conflicts**: Uses recency, reliability, evidence strength to resolve conflicts
4. **Prioritizes Knowledge**: Ranks by relevance, reliability, recency, evidence, success rate
5. **Generates Insights**: Creates validation rules, enrichment suggestions, error predictions

This synthesis enables the Conversational Server to make intelligent decisions based on comprehensive knowledge from all sources.

