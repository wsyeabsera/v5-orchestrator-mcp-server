# Data Flow

## Overview

This document describes the data flow through the Conversational Server, showing how queries are processed, knowledge is queried, and enriched queries are passed to the orchestrator.

## Request Flow: User to Orchestrator

### Complete Flow

```mermaid
sequenceDiagram
    participant User
    participant Conv as Conversational Server
    participant Orch as Orchestrator MCP
    participant Agents as Agents MCP
    participant Basis as Basis MCP
    participant Pinecone as Pinecone
    participant DB as MongoDB
    
    User->>Conv: Natural Language Query
    
    Note over Conv: Pre-flight Validation
    Conv->>Agents: Query Tool Performance
    Agents-->>Conv: Required Parameters
    Conv->>Conv: Validate Query Structure
    
    Note over Conv: Error Anticipation
    Conv->>Pinecone: Semantic Search (Query Embedding)
    Pinecone-->>Conv: Similar Execution IDs
    Conv->>Orch: Get Execution Patterns
    Orch-->>Conv: Failure Patterns
    Conv->>Agents: Get Agent Insights
    Agents-->>Conv: Warnings & Rules
    Conv->>Conv: Calculate Risk Score
    
    Note over Conv: Input Enrichment
    Conv->>DB: Get Conversation Context
    DB-->>Conv: Conversation History
    Conv->>Agents: Get User Preferences
    Agents-->>Conv: Preferences & Defaults
    Conv->>Pinecone: Search Parameter Memory
    Pinecone-->>Conv: Optimal Parameter Values
    Conv->>Conv: Enrich Query
    
    Note over Conv: Fulfillment Verification
    Conv->>Basis: Verify Facility Exists
    Basis-->>Conv: Facility Data
    Conv->>Basis: Verify Contract Exists
    Basis-->>Conv: Contract Data
    Conv->>Conv: Verify Prerequisites
    
    alt Query Needs Clarification
        Conv->>User: Ask Clarifying Questions
        User->>Conv: Provide Answers
        Conv->>Conv: Refine Query
    end
    
    Conv->>Orch: Enriched & Validated Query
    Orch->>Agents: Execute Workflow
    Agents->>Basis: Execute Tools
    Basis->>DB: Database Operations
    DB-->>Basis: Results
    Basis-->>Agents: Tool Results
    Agents-->>Orch: Execution Results
    Orch-->>Conv: Orchestration Results
    Conv-->>User: Final Response
```

## Knowledge Query Flow

### How Knowledge is Retrieved

```mermaid
graph TB
    Query[User Query] --> Classify[Classify Query Type]
    
    Classify --> OrchQuery[Query Orchestrator]
    Classify --> AgentsQuery[Query Agents]
    Classify --> BasisQuery[Query Basis]
    Classify --> VectorQuery[Vector Search]
    
    OrchQuery --> OrchPatterns[Execution Patterns]
    OrchQuery --> OrchMemories[Execution Memories]
    OrchQuery --> OrchMetrics[Performance Metrics]
    
    AgentsQuery --> AgentsToolPerf[Tool Performance]
    AgentsQuery --> AgentsInsights[Agent Insights]
    AgentsQuery --> AgentsPatterns[Memory Patterns]
    AgentsQuery --> AgentsPrefs[User Preferences]
    
    BasisQuery --> BasisValidate[Data Validation]
    BasisQuery --> BasisCheck[Prerequisite Check]
    
    VectorQuery --> VectorExec[Execution Embeddings]
    VectorQuery --> VectorTasks[Task Embeddings]
    VectorQuery --> VectorParams[Parameter Memory]
    
    OrchPatterns --> Synthesize[Synthesize Knowledge]
    OrchMemories --> Synthesize
    OrchMetrics --> Synthesize
    AgentsToolPerf --> Synthesize
    AgentsInsights --> Synthesize
    AgentsPatterns --> Synthesize
    AgentsPrefs --> Synthesize
    BasisValidate --> Synthesize
    BasisCheck --> Synthesize
    VectorExec --> Synthesize
    VectorTasks --> Synthesize
    VectorParams --> Synthesize
    
    Synthesize --> Apply[Apply to Query]
    
    style Synthesize fill:#667eea
    style Apply fill:#4ecdc4
```

## Validation and Enrichment Flow

### Detailed Processing Steps

```mermaid
flowchart TD
    Start[User Query Received] --> Validate[1. Pre-flight Validation]
    
    Validate --> CheckSchema[Check Tool Schema]
    CheckSchema --> ExtractParams[Extract Parameters]
    ExtractParams --> IdentifyGaps[Identify Missing Parameters]
    IdentifyGaps --> Categorize[Categorize Missing Data]
    
    Categorize --> Anticipate[2. Error Anticipation]
    
    Anticipate --> MatchPattern[Match Query Patterns]
    MatchPattern --> AnalyzeRisk[Analyze Risk Factors]
    AnalyzeRisk --> CheckInsights[Check Agent Insights]
    CheckInsights --> CalculateRisk[Calculate Risk Score]
    
    CalculateRisk --> Enrich[3. Input Enrichment]
    
    Enrich --> ResolveRefs[Resolve References]
    ResolveRefs --> InferParams[Infer Parameters]
    InferParams --> AddContext[Add Context]
    AddContext --> ApplyPrefs[Apply Preferences]
    
    ApplyPrefs --> Verify[4. Fulfillment Verification]
    
    Verify --> CheckPrereqs[Check Prerequisites]
    CheckPrereqs --> ValidateData[Validate Data Existence]
    ValidateData --> CheckConsistency[Check Data Consistency]
    
    CheckConsistency --> NeedsRefine{Needs<br/>Refinement?}
    
    NeedsRefine -->|Yes| Refine[5. Query Refinement]
    Refine --> AskClarify[Ask Clarifying Questions]
    AskClarify --> WaitUser[Wait for User Response]
    WaitUser --> Incorporate[Incorporate Responses]
    Incorporate --> Verify
    
    NeedsRefine -->|No| Ready[Query Ready]
    Ready --> Execute[Execute via Orchestrator]
    
    style Validate fill:#ff6b6b
    style Anticipate fill:#f9ca24
    style Enrich fill:#4ecdc4
    style Verify fill:#45b7d1
    style Refine fill:#a29bfe
    style Ready fill:#6c5ce7
```

## Error Prevention Flow

### How Errors are Prevented

```mermaid
graph TB
    Query[User Query] --> Validate[Validation Phase]
    
    Validate --> MissingParams{Missing<br/>Parameters?}
    MissingParams -->|Yes| Resolve[Resolve from Knowledge]
    MissingParams -->|No| CheckPattern[Check Patterns]
    
    Resolve --> CanResolve{Can<br/>Resolve?}
    CanResolve -->|Yes| Enrich[Enrich Query]
    CanResolve -->|No| AskUser[Ask User]
    AskUser --> Enrich
    
    CheckPattern --> MatchFailure{Match Failure<br/>Pattern?}
    MatchFailure -->|Yes| Prevent[Prevent Error]
    MatchFailure -->|No| CheckPrereqs[Check Prerequisites]
    
    Prevent --> Suggest[Suggest Fix]
    Suggest --> Enrich
    
    CheckPrereqs --> PrereqsExist{Prerequisites<br/>Exist?}
    PrereqsExist -->|No| Warn[Warn User]
    PrereqsExist -->|Yes| CheckData[Check Data Consistency]
    
    Warn --> Enrich
    
    CheckData --> DataValid{Data<br/>Valid?}
    DataValid -->|No| Flag[Flag Issue]
    DataValid -->|Yes| Ready[Ready for Execution]
    
    Flag --> Enrich
    Enrich --> Ready
    
    style Validate fill:#ff6b6b
    style Prevent fill:#f9ca24
    style Enrich fill:#4ecdc4
    style Ready fill:#6c5ce7
```

## Parallel Knowledge Query Flow

### Optimized Query Strategy

```mermaid
sequenceDiagram
    participant Conv as Conversational Server
    participant Orch as Orchestrator
    participant Agents as Agents
    participant Basis as Basis
    participant Pinecone as Pinecone
    
    Note over Conv: Parallel Knowledge Queries
    
    par Query Orchestrator
        Conv->>Orch: Get Execution Patterns
        Orch-->>Conv: Patterns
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
    Conv->>Conv: Combine Results
    Conv->>Conv: Apply to Query
```

## Context Flow

### Conversation Context Management

```mermaid
graph LR
    Query1[Query 1:<br/>Create Facility] --> Store1[Store Context]
    Store1 --> Entity1[Entity: facility CWH-001]
    
    Query2[Query 2:<br/>Create Shipment<br/>for that facility] --> Retrieve[Retrieve Context]
    Retrieve --> Resolve[Resolve 'that'<br/>→ CWH-001]
    Resolve --> Enrich2[Enrich Query 2]
    Enrich2 --> Store2[Update Context]
    Store2 --> Entity2[Entities:<br/>facility CWH-001<br/>shipment SH-001]
    
    Query3[Query 3:<br/>Update it] --> Retrieve2[Retrieve Context]
    Retrieve2 --> Resolve2[Resolve 'it'<br/>→ SH-001]
    Resolve2 --> Enrich3[Enrich Query 3]
    
    style Store1 fill:#4ecdc4
    style Store2 fill:#4ecdc4
    style Retrieve fill:#45b7d1
    style Retrieve2 fill:#45b7d1
```

## Response Flow

### How Responses are Generated

```mermaid
sequenceDiagram
    participant Conv as Conversational Server
    participant Orch as Orchestrator
    participant User
    
    Conv->>Orch: Enriched Query
    Orch->>Orch: Execute Workflow
    Orch-->>Conv: Execution Results
    
    alt Execution Successful
        Conv->>Conv: Extract Results
        Conv->>Conv: Format Response
        Conv-->>User: Success Response
    else Execution Failed
        Conv->>Conv: Analyze Failure
        Conv->>Conv: Check if Preventable
        alt Was Preventable
            Conv-->>User: Error + Prevention Suggestion
        else Not Preventable
            Conv-->>User: Error + Retry Suggestion
        end
    else Needs User Input
        Conv->>Conv: Extract Pending Inputs
        Conv-->>User: Request User Input
        User-->>Conv: Provide Input
        Conv->>Orch: Resume with Input
    end
```

## Advanced Flow: Query Classification and Optimization

### Classification and Optimization Flow

```mermaid
sequenceDiagram
    participant User
    participant Conv as Conversational Server
    participant Cache as Cache
    participant Orch as Orchestrator
    participant Agents as Agents
    
    User->>Conv: Query
    Conv->>Conv: Classify Query
    Conv->>Cache: Check Cached Patterns
    Cache-->>Conv: Cached Patterns (if available)
    Conv->>Orch: Query Similar Executions
    Orch-->>Conv: Similar Executions
    Conv->>Conv: Determine Category & Complexity
    Conv->>Conv: Select Optimal Config
    Conv->>Conv: Optimize Query Structure
    Conv->>Conv: Apply Category-Specific Rules
    Conv->>User: Stream Progress
    Conv->>Orch: Optimized Query
```

## Advanced Flow: Knowledge Synthesis

### Knowledge Synthesis Flow

```mermaid
sequenceDiagram
    participant Conv as Conversational Server
    participant Orch as Orchestrator
    participant Agents as Agents
    participant Basis as Basis
    participant Synthesizer as Knowledge Synthesizer
    
    Note over Conv: Parallel Knowledge Queries
    Conv->>Orch: Query Patterns
    Conv->>Agents: Query Performance
    Conv->>Basis: Validate Data
    
    Orch-->>Conv: Patterns
    Agents-->>Conv: Performance
    Basis-->>Conv: Validation
    
    Conv->>Synthesizer: All Knowledge
    Synthesizer->>Synthesizer: Resolve Conflicts
    Synthesizer->>Synthesizer: Prioritize Knowledge
    Synthesizer->>Synthesizer: Generate Insights
    Synthesizer-->>Conv: Synthesized Insights
    Conv->>Conv: Apply to Query
```

## Advanced Flow: Confidence-Based Processing

### Confidence-Guided Flow

```mermaid
flowchart TD
    Query[User Query] --> Classify[Classify Query]
    Classify --> Score[Calculate Confidence]
    Score --> High{Confidence<br/>>= 70?}
    High -->|Yes| Auto[Auto-Process]
    High -->|No| Medium{Confidence<br/>>= 50?}
    Medium -->|Yes| Confirm[Request Confirmation]
    Medium -->|No| Clarify[Request Clarification]
    Auto --> Execute[Execute]
    Confirm --> Execute
    Clarify --> Execute
```

## Advanced Flow: Caching and Fallback

### Caching and Fallback Flow

```mermaid
sequenceDiagram
    participant Conv as Conversational Server
    participant L1Cache as L1 Cache
    participant L2Cache as L2 Cache
    participant Source as Knowledge Source
    
    Conv->>L1Cache: Check Cache
    L1Cache-->>Conv: Cache Miss
    Conv->>L2Cache: Check Cache
    L2Cache-->>Conv: Cache Miss
    Conv->>Source: Query Source
    Source-->>Conv: Timeout/Error
    Conv->>Conv: Use Fallback Strategy
    Conv->>Conv: Use Default Rules
    Conv->>Conv: Continue Processing
```

## Data Flow Summary

### Key Flows

1. **Request Flow**: User → Conversational Server → Orchestrator → Agents → Basis → Database
2. **Knowledge Flow**: Conversational Server queries all three layers in parallel for knowledge
3. **Validation Flow**: Query validated against schemas, patterns, and prerequisites
4. **Enrichment Flow**: Query enriched with context, preferences, and inferred parameters
5. **Context Flow**: Conversation history maintained and used for reference resolution
6. **Response Flow**: Results flow back through layers to user
7. **Classification Flow**: Query classified by type and complexity for optimal processing
8. **Synthesis Flow**: Knowledge from multiple sources synthesized into insights
9. **Optimization Flow**: Query optimized to match successful patterns
10. **Caching Flow**: Frequently accessed knowledge cached for performance
11. **Streaming Flow**: Real-time progress streamed to users
12. **Fallback Flow**: Graceful degradation when knowledge unavailable

### Performance Characteristics

- **Validation Time**: <200ms (parallel schema checks, cached when possible)
- **Knowledge Query Time**: <300ms (parallel queries to all servers, cached when available)
- **Enrichment Time**: <100ms (local processing, cached patterns)
- **Classification Time**: <50ms (cached patterns, fast matching)
- **Synthesis Time**: <100ms (local processing, cached knowledge)
- **Optimization Time**: <50ms (pattern matching, cached optimizations)
- **Total Pre-processing**: <500ms end-to-end (with caching)
- **Orchestrator Execution**: Variable (depends on query complexity)

### Caching Impact

- **Cache Hit Rate**: Target 80%+ for frequently accessed knowledge
- **Latency Reduction**: 90%+ reduction for cached data (<10ms vs. 50-300ms)
- **Load Reduction**: 80%+ reduction in queries to knowledge sources

