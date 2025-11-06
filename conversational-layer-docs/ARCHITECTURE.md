# Architecture

## System Architecture

The Conversational Server operates as the **4th layer** in a four-layer intelligent system stack, positioned between users/clients and the orchestrator.

```mermaid
graph TB
    User[User/Client] -->|Natural Language Query| Conv[Conversational Server<br/>Port 6000]
    
    Conv -->|Validated & Enriched Query| Orch[Orchestrator MCP Server<br/>Port 5001]
    Conv -->|Query Knowledge| Orch
    Conv -->|Query Knowledge| Agents[Agents MCP Server<br/>Port 4000]
    Conv -->|Validate Data| Basis[Basis MCP Server<br/>Port 3000]
    
    Orch --> Agents
    Agents --> Basis
    Basis --> DB[(MongoDB)]
    
    Conv -->|Vector Search| Pinecone[(Pinecone<br/>Vector DB)]
    Orch -->|Store Embeddings| Pinecone
    Agents -->|Store Embeddings| Pinecone
    
    style Conv fill:#667eea
    style Orch fill:#4a90e2
    style Agents fill:#50c878
    style Basis fill:#f39c12
```

## Four-Layer Stack

### Layer 1: Basis MCP Server (Port 3000)
**Role**: Data layer
- Direct database operations (CRUD)
- 26 tools for facilities, contracts, shipments, inspections, contaminants
- No intelligence, pure data access

### Layer 2: Agents MCP Server (Port 4000)
**Role**: Intelligence layer
- Thought → Plan → Execute → Summary workflow
- Memory system, pattern recognition
- Tool performance tracking
- Agent insights and learnings

### Layer 3: Orchestrator MCP Server (Port 5001)
**Role**: Coordination layer
- Manages complete agent workflow
- Execution history and patterns
- Performance metrics and confidence scores
- Streaming and user input handling

### Layer 4: Conversational Server (Port 6000) - NEW
**Role**: Pre-processing and validation layer
- Pre-flight validation
- Error anticipation
- Input enrichment
- Fulfillment verification

## Component Overview

### Core Components

```mermaid
graph LR
    Input[User Query] --> Validator[Query Validator]
    Validator --> Enricher[Query Enricher]
    Enricher --> Verifier[Fulfillment Verifier]
    Verifier --> Anticipator[Error Anticipator]
    Anticipator --> Output[Enriched Query]
    
    Knowledge[Knowledge Base] --> Validator
    Knowledge --> Enricher
    Knowledge --> Verifier
    Knowledge --> Anticipator
    
    Context[Conversation Context] --> Enricher
    Context --> Verifier
    
    style Validator fill:#ff6b6b
    style Enricher fill:#4ecdc4
    style Verifier fill:#45b7d1
    style Anticipator fill:#f9ca24
```

### 1. Query Validator
- Validates query structure and completeness
- Checks against tool schemas and requirements
- Identifies missing required parameters
- Categorizes missing data (resolvable, must ask, can infer)

### 2. Query Enricher
- Resolves references from conversation history
- Infers missing parameters from patterns
- Adds context from past executions
- Applies user preferences and defaults

### 3. Fulfillment Verifier
- Verifies all prerequisites exist
- Checks data dependencies
- Validates data consistency
- Confirms all requirements are met

### 4. Error Anticipator
- Analyzes query against failure patterns
- Predicts likely error points
- Suggests preventive measures
- Flags high-risk queries

### 5. Query Classifier
- Classifies queries by type (analytical, creative, procedural, etc.)
- Assesses complexity (simple, medium, complex)
- Routes to optimal configurations
- Applies category-specific validation rules

### 6. Knowledge Synthesizer
- Combines knowledge from multiple sources
- Resolves conflicts between knowledge sources
- Prioritizes knowledge by reliability
- Synthesizes into actionable insights

### 7. Query Optimizer
- Transforms queries to match successful patterns
- Resolves ambiguities through transformation
- Applies learned optimizations
- Normalizes query structure

### 8. Confidence Scorer
- Scores confidence in validation decisions
- Scores confidence in enrichment decisions
- Scores confidence in error predictions
- Uses confidence thresholds for decision-making

### 9. Cache Manager
- Manages cached knowledge
- Handles cache invalidation
- Provides fallback when sources unavailable
- Optimizes cache performance

### 10. Streaming Manager
- Streams validation progress to users
- Streams enrichment steps
- Streams clarification questions
- Provides real-time feedback

## Data Flow Architecture

### Request Flow

```mermaid
sequenceDiagram
    participant User
    participant Conv as Conversational Server
    participant Orch as Orchestrator
    participant Agents as Agents Server
    participant Basis as Basis Server
    participant DB as MongoDB
    
    User->>Conv: Natural Language Query
    Conv->>Conv: Validate Query
    Conv->>Orch: Query Execution Patterns
    Conv->>Agents: Query Tool Performance
    Conv->>Basis: Validate Prerequisites
    Conv->>Conv: Enrich Query
    Conv->>Conv: Verify Fulfillment
    Conv->>Conv: Anticipate Errors
    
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

## Port and Connection Details

### Conversational Server (Port 6000)
- **MCP Server**: Exposes conversational tools to clients
- **MCP Client**: Connects to orchestrator, agents, and basis servers
- **Protocol**: JSON-RPC 2.0 over HTTP/SSE
- **Transport**: HTTP + Server-Sent Events (SSE)

### Connections

| Server | Port | Role | Purpose |
|--------|------|------|---------|
| Orchestrator MCP | 5001 | Client | Query execution patterns, memories, similar executions |
| Agents MCP | 4000 | Client | Query tool performance, insights, memory patterns |
| Basis MCP | 3000 | Client | Validate data existence, check prerequisites |
| Pinecone | - | Client | Semantic search across all execution history |

## Knowledge Integration

The Conversational Server integrates knowledge from all three layers:

```mermaid
graph TB
    Conv[Conversational Server]
    
    Conv -->|Execution Patterns| Orch[Orchestrator<br/>Execution Patterns<br/>Execution Memories<br/>Performance Metrics]
    
    Conv -->|Tool Intelligence| Agents[Agents Server<br/>Tool Performance<br/>Agent Insights<br/>Memory Patterns<br/>User Preferences]
    
    Conv -->|Data Validation| Basis[Basis Server<br/>Facility Existence<br/>Contract Validation<br/>Data Consistency]
    
    Conv -->|Semantic Search| Pinecone[Pinecone<br/>Execution Embeddings<br/>Task Similarity<br/>Parameter Memory]
    
    style Conv fill:#667eea
```

## Deployment Architecture

### Standalone Service
- Runs as independent Node.js/TypeScript service
- Own MongoDB database for conversation context
- Own Pinecone index for conversational patterns
- Connects to existing servers via MCP protocol

### Scalability
- Stateless design (context stored in database)
- Horizontal scaling support
- Connection pooling to downstream servers
- Caching layer for frequently accessed knowledge

## Technology Stack

- **Language**: TypeScript
- **Framework**: Express.js (HTTP server)
- **Protocol**: Model Context Protocol (MCP)
- **Database**: MongoDB (conversation context)
- **Vector DB**: Pinecone (semantic search)
- **Communication**: JSON-RPC 2.0 over HTTP/SSE
- **Caching**: Redis (L2 cache) + In-memory (L1 cache)
- **Streaming**: Server-Sent Events (SSE)

## Advanced Components

### Query Classification System
The Query Classifier analyzes queries to determine category and complexity, enabling category-specific validation and optimization. See [Query Classification](./QUERY_CLASSIFICATION.md) for details.

### Confidence Scoring System
The Confidence Scorer quantifies the reliability of all decisions, enabling informed decision-making and appropriate fallback strategies. See [Confidence Scoring](./CONFIDENCE_SCORING.md) for details.

### Knowledge Synthesis Engine
The Knowledge Synthesizer combines knowledge from orchestrator, agents, and basis servers, resolving conflicts and prioritizing by reliability. See [Knowledge Synthesis](./KNOWLEDGE_SYNTHESIS.md) for details.

### Fallback System
The Fallback Manager handles unavailable knowledge sources, low confidence decisions, and processing errors with graceful degradation. See [Fallback Mechanisms](./FALLBACK_MECHANISMS.md) for details.

### Caching System
The Cache Manager optimizes performance by caching frequently accessed knowledge, tool schemas, and validation results. See [Caching Strategy](./CACHING_STRATEGY.md) for details.

### Streaming System
The Streaming Manager provides real-time feedback to users during validation, enrichment, and error anticipation. See [Streaming Support](./STREAMING_SUPPORT.md) for details.

### Query Optimization Engine
The Query Optimizer transforms queries to match successful patterns, resolve ambiguities, and apply learned optimizations. See [Query Optimization](./QUERY_OPTIMIZATION.md) for details.

