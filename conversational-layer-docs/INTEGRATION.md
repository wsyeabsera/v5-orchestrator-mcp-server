# Integration with Existing Servers

## Overview

The Conversational Server integrates with all three existing MCP servers as an **MCP client**, querying their knowledge and capabilities to make intelligent pre-processing decisions. It acts as a **smart intermediary** between users and the orchestrator.

## Integration Architecture

```mermaid
graph TB
    Conv[Conversational Server<br/>Port 6000]
    
    Conv -->|MCP Client| Orch[Orchestrator MCP Server<br/>Port 5001]
    Conv -->|MCP Client| Agents[Agents MCP Server<br/>Port 4000]
    Conv -->|MCP Client| Basis[Basis MCP Server<br/>Port 3000]
    
    Conv -->|Vector Search| Pinecone[Pinecone<br/>Vector Database]
    
    style Conv fill:#667eea
    style Orch fill:#4a90e2
    style Agents fill:#50c878
    style Basis fill:#f39c12
```

## Integration with Orchestrator MCP Server (Port 5001)

### Purpose
Query execution history, patterns, and memories to anticipate errors and enrich queries.

### Connection Details
- **Protocol**: MCP (JSON-RPC 2.0)
- **Transport**: HTTP + SSE
- **URL**: `http://localhost:5001/sse` (configurable)
- **Role**: MCP Client

### Knowledge Queried

#### 1. Execution Patterns
- **What**: Success/failure patterns from past executions
- **Why**: Predict likely failure points for similar queries
- **How**: Query `ExecutionPattern` model via MCP tools
- **Use Case**: "Similar queries failed 80% of the time due to missing facilityId"

#### 2. Execution Memories
- **What**: Successful patterns and learnings stored as memories
- **Why**: Apply proven approaches from past successes
- **How**: Semantic search via Pinecone embeddings
- **Use Case**: "Similar successful query used facilityId from shortCode lookup"

#### 3. Similar Executions
- **What**: Past executions with similar queries
- **Why**: Learn from what worked or failed before
- **How**: Vector similarity search in Pinecone
- **Use Case**: "Find 5 most similar successful executions to this query"

#### 4. Performance Metrics
- **What**: Historical performance data per query type
- **Why**: Understand typical success rates and latency
- **How**: Query `PerformanceMetrics` model
- **Use Case**: "This query type has 95% success rate with avg 2.3s latency"

#### 5. Confidence Scores
- **What**: Confidence levels from past executions
- **Why**: Understand reliability of similar queries
- **How**: Query `ConfidenceScore` model
- **Use Case**: "Similar queries had low confidence (0.6), suggesting ambiguity"

### Integration Pattern

```mermaid
sequenceDiagram
    participant Conv as Conversational Server
    participant Orch as Orchestrator MCP
    
    Conv->>Orch: initialize (MCP handshake)
    Orch-->>Conv: Capabilities
    
    Conv->>Orch: tools/call: search_similar_executions
    Orch-->>Conv: Similar execution IDs
    
    Conv->>Orch: tools/call: get_execution_pattern
    Orch-->>Conv: Pattern data
    
    Conv->>Orch: tools/call: retrieve_memories
    Orch-->>Conv: Relevant memories
```

## Integration with Agents MCP Server (Port 4000)

### Purpose
Query tool performance, agent insights, memory patterns, and user preferences to validate and enrich queries.

### Connection Details
- **Protocol**: MCP (JSON-RPC 2.0)
- **Transport**: HTTP + SSE
- **URL**: `http://localhost:4000/sse` (configurable)
- **Role**: MCP Client

### Knowledge Queried

#### 1. Tool Performance
- **What**: Success rates, common errors, optimal contexts for each tool
- **Why**: Validate tool selection and predict parameter requirements
- **How**: Query `ToolPerformance` model
- **Use Case**: "create_facility tool requires name, shortCode, location - missing location"

#### 2. Agent Insights
- **What**: Learned rules, optimizations, warnings from agents
- **Why**: Apply agent-learned best practices and warnings
- **How**: Query `AgentInsight` model
- **Use Case**: "Planner insight: Always verify facility exists before creating shipment"

#### 3. Memory Patterns
- **What**: Successful query patterns, plan patterns, tool sequences
- **Why**: Apply proven patterns from past successes
- **How**: Query `MemoryPattern` model
- **Use Case**: "Query pattern 'create_*_for_facility' has 90% success rate with this sequence"

#### 4. User Preferences
- **What**: User-specific tool preferences, parameter defaults, workflow preferences
- **Why**: Personalize queries with user's preferred defaults
- **How**: Query `UserPreference` model
- **Use Case**: "User typically uses location format 'City, State' for facilities"

#### 5. Task Similarity
- **What**: Similar past tasks with their outcomes
- **Why**: Learn from similar task executions
- **How**: Vector similarity search in Pinecone
- **Use Case**: "Find similar tasks to understand what parameters were used"

### Integration Pattern

```mermaid
sequenceDiagram
    participant Conv as Conversational Server
    participant Agents as Agents MCP
    
    Conv->>Agents: initialize (MCP handshake)
    Agents-->>Conv: Capabilities
    
    Conv->>Agents: tools/call: get_tool_performance
    Agents-->>Conv: Tool performance data
    
    Conv->>Agents: tools/call: get_agent_insights
    Agents-->>Conv: Relevant insights
    
    Conv->>Agents: tools/call: query_memory
    Agents-->>Conv: Memory patterns
```

## Integration with Basis MCP Server (Port 3000)

### Purpose
Validate data existence and check prerequisites before execution.

### Connection Details
- **Protocol**: MCP (JSON-RPC 2.0)
- **Transport**: HTTP + SSE
- **URL**: `http://localhost:3000/sse` (configurable)
- **Role**: MCP Client

### Knowledge Queried

#### 1. Data Existence Validation
- **What**: Verify entities exist before referencing them
- **Why**: Prevent "not found" errors during execution
- **How**: Query CRUD tools (get_facility, get_contract, etc.)
- **Use Case**: "Verify facility CWH-001 exists before creating shipment"

#### 2. Prerequisite Checking
- **What**: Check dependencies before operations
- **Why**: Ensure all prerequisites are met
- **How**: Query list tools to verify existence
- **Use Case**: "Check if contract exists before creating shipment"

#### 3. Data Consistency
- **What**: Validate relationships and references
- **Why**: Ensure data integrity before execution
- **How**: Query related entities
- **Use Case**: "Verify shipment's facilityId matches existing facility"

### Integration Pattern

```mermaid
sequenceDiagram
    participant Conv as Conversational Server
    participant Basis as Basis MCP
    
    Conv->>Basis: initialize (MCP handshake)
    Basis-->>Conv: Capabilities (26 tools)
    
    Conv->>Basis: tools/call: get_facility
    Basis-->>Conv: Facility data or not found
    
    Conv->>Basis: tools/call: list_contracts
    Basis-->>Conv: Contract list
    
    Conv->>Basis: tools/call: get_shipment
    Basis-->>Conv: Shipment data
```

## Integration Patterns

### 1. Knowledge Query Pattern
**When**: Need to query historical knowledge
**How**: 
1. Connect as MCP client
2. Call appropriate tool (e.g., `search_similar_executions`)
3. Process results
4. Use knowledge for validation/enrichment

### 2. Data Validation Pattern
**When**: Need to verify data existence
**How**:
1. Connect to Basis MCP
2. Call get/list tools
3. Verify existence
4. Flag missing prerequisites

### 3. Semantic Search Pattern
**When**: Need to find similar past executions
**How**:
1. Generate query embedding
2. Search Pinecone via orchestrator/agents
3. Retrieve similar executions
4. Extract patterns and insights

### 4. Multi-Source Aggregation Pattern
**When**: Need knowledge from multiple sources
**How**:
1. Query orchestrator for execution patterns
2. Query agents for tool performance
3. Query basis for data validation
4. Aggregate and synthesize knowledge

## Data Access Strategies

### Strategy 1: Proactive Knowledge Loading
- Load relevant knowledge at query validation time
- Cache frequently accessed patterns
- Pre-fetch based on query classification

### Strategy 2: On-Demand Querying
- Query knowledge only when needed
- Lazy loading for performance
- Parallel queries when possible

### Strategy 3: Semantic Search First
- Use Pinecone for fast similarity search
- Then query MongoDB for detailed data
- Combine vector and structured search

### Strategy 4: Pattern Matching
- Match query patterns against known patterns
- Apply pattern-specific validation rules
- Use pattern success rates for confidence

## Protocol Details

### MCP Protocol
- **Version**: 2024-11-05
- **Method**: JSON-RPC 2.0
- **Transport**: HTTP POST for requests, SSE for streaming
- **Error Handling**: Standard JSON-RPC error codes

### Connection Lifecycle
1. **Initialize**: MCP handshake with each server
2. **Discover**: List available tools and capabilities
3. **Query**: Call tools to retrieve knowledge
4. **Process**: Use knowledge for validation/enrichment
5. **Execute**: Pass enriched query to orchestrator

## Error Handling

### Connection Failures
- Graceful degradation if server unavailable
- Fallback to cached knowledge
- Continue with available knowledge sources

### Query Failures
- Retry with exponential backoff
- Use default/fallback values
- Log for monitoring and improvement

### Timeout Handling
- Set reasonable timeouts per query
- Parallel queries where possible
- Fail fast for non-critical knowledge

