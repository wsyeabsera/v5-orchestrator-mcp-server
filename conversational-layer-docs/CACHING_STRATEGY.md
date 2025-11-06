# Caching Strategy

## Overview

The Caching Strategy optimizes performance and reduces load on knowledge sources by caching frequently accessed knowledge, validation results, and user preferences. This enables fast response times and graceful degradation when knowledge sources are unavailable.

## Purpose

Caching serves multiple critical functions:

- **Performance Optimization**: Reduce query latency by serving cached data
- **Load Reduction**: Decrease load on orchestrator, agents, and basis servers
- **Availability**: Provide knowledge when sources are unavailable
- **Cost Reduction**: Reduce API calls and database queries
- **Consistency**: Maintain consistent responses for similar queries

## What Gets Cached

### 1. Tool Schemas and Requirements

**What**: Tool input schemas, required parameters, optional parameters

**Cache Duration**: 1 hour (schemas change infrequently)

**Cache Key**: `tool_schema:{toolName}`

**Example**:
```json
{
  "toolName": "create_facility",
  "requiredParams": ["name", "shortCode", "location"],
  "optionalParams": [],
  "schema": {...},
  "cachedAt": "2025-01-15T10:00:00Z"
}
```

**Use Case**: Fast schema validation without querying agents server

### 2. Execution Patterns

**What**: Execution patterns from orchestrator server

**Cache Duration**: 30 minutes (patterns update periodically)

**Cache Key**: `execution_pattern:{patternType}:{queryPattern}`

**Example**:
```json
{
  "patternType": "failure",
  "queryPattern": "create_shipment_without_contract",
  "successRate": 0.2,
  "cachedAt": "2025-01-15T10:00:00Z"
}
```

**Use Case**: Fast pattern matching for error anticipation

### 3. Tool Performance Data

**What**: Tool performance metrics from agents server

**Cache Duration**: 15 minutes (performance updates frequently)

**Cache Key**: `tool_performance:{toolName}`

**Example**:
```json
{
  "toolName": "create_facility",
  "successRate": 0.95,
  "commonErrors": [...],
  "cachedAt": "2025-01-15T10:00:00Z"
}
```

**Use Case**: Fast tool performance lookup for validation

### 4. User Preferences

**What**: User-specific preferences and defaults

**Cache Duration**: 1 hour (preferences change infrequently)

**Cache Key**: `user_preferences:{userContext}`

**Example**:
```json
{
  "userContext": "user_123",
  "preferences": {
    "location": "Chicago, IL",
    "shortCodeFormat": "CITY-###"
  },
  "cachedAt": "2025-01-15T10:00:00Z"
}
```

**Use Case**: Fast preference lookup for enrichment

### 5. Agent Insights

**What**: Relevant agent insights for query types

**Cache Duration**: 1 hour (insights update infrequently)

**Cache Key**: `agent_insights:{context}:{insightType}`

**Example**:
```json
{
  "context": "shipment_creation",
  "insights": [
    {
      "insight": "Always verify facility exists",
      "confidence": 0.95
    }
  ],
  "cachedAt": "2025-01-15T10:00:00Z"
}
```

**Use Case**: Fast insight lookup for error prevention

### 6. Validation Results

**What**: Validation results for similar queries

**Cache Duration**: 5 minutes (results may change with data)

**Cache Key**: `validation_result:{queryHash}`

**Example**:
```json
{
  "queryHash": "abc123",
  "validation": {
    "missingParams": ["contractId"],
    "resolvable": ["facilityId"],
    "confidence": 85
  },
  "cachedAt": "2025-01-15T10:00:00Z"
}
```

**Use Case**: Fast validation for identical queries

### 7. Entity Existence

**What**: Entity existence checks from basis server

**Cache Duration**: 2 minutes (data changes frequently)

**Cache Key**: `entity_exists:{entityType}:{entityId}`

**Example**:
```json
{
  "entityType": "facility",
  "entityId": "CWH-001",
  "exists": true,
  "cachedAt": "2025-01-15T10:00:00Z"
}
```

**Use Case**: Fast prerequisite validation

## Cache Architecture

### Cache Layers

```mermaid
graph TB
    Query[Query] --> L1[L1: In-Memory Cache<br/>Fast, Small]
    L1 --> Hit1{Cache<br/>Hit?}
    Hit1 -->|Yes| Return1[Return Cached]
    Hit1 -->|No| L2[L2: Redis Cache<br/>Fast, Medium]
    L2 --> Hit2{Cache<br/>Hit?}
    Hit2 -->|Yes| Return2[Return & Update L1]
    Hit2 -->|No| Source[Query Source]
    Source --> Update[Update L2 & L1]
    
    style L1 fill:#4ecdc4
    style L2 fill:#45b7d1
    style Source fill:#f39c12
```

### L1 Cache: In-Memory

**Characteristics**:
- Fastest access (<1ms)
- Limited size (100MB)
- Process-local
- Volatile (lost on restart)

**Use Cases**:
- Frequently accessed tool schemas
- Active user preferences
- Recent validation results

### L2 Cache: Redis/Database

**Characteristics**:
- Fast access (<10ms)
- Larger size (1GB+)
- Shared across instances
- Persistent

**Use Cases**:
- Execution patterns
- Tool performance data
- User preferences
- Agent insights

## Cache Invalidation

### Invalidation Strategies

#### Strategy 1: Time-Based (TTL)

**How**: Cache expires after time-to-live

**Use Cases**:
- Tool schemas (1 hour TTL)
- Execution patterns (30 min TTL)
- Tool performance (15 min TTL)

**Example**:
```typescript
cache.set("tool_schema:create_facility", schema, { ttl: 3600 });
```

#### Strategy 2: Event-Based

**How**: Invalidate on specific events

**Use Cases**:
- Tool schema changes → Invalidate schema cache
- User preference updates → Invalidate preference cache
- Execution pattern updates → Invalidate pattern cache

**Example**:
```typescript
onToolSchemaUpdate(toolName) {
  cache.delete(`tool_schema:${toolName}`);
}
```

#### Strategy 3: Version-Based

**How**: Include version in cache key

**Use Cases**:
- Schema versions
- Pattern versions
- Performance data versions

**Example**:
```typescript
cacheKey = `tool_schema:${toolName}:v${version}`;
```

#### Strategy 4: Manual Invalidation

**How**: Manually invalidate when needed

**Use Cases**:
- Data corrections
- Configuration changes
- Emergency updates

**Example**:
```typescript
cache.invalidate("tool_performance:create_facility");
```

### Invalidation Priority

1. **Critical**: Invalidate immediately (schema changes, critical errors)
2. **Important**: Invalidate within 5 minutes (performance updates)
3. **Normal**: Invalidate on next access (stale data acceptable)
4. **Low**: Let TTL expire (non-critical data)

## Cache Warming

### Pre-Loading Strategy

**What**: Pre-load frequently accessed knowledge

**When**: 
- Server startup
- Periodic refresh
- After invalidation

**What to Pre-Load**:
- Common tool schemas
- Frequently used execution patterns
- Active user preferences
- Recent agent insights

### Warming Process

```mermaid
sequenceDiagram
    participant Server as Conversational Server
    participant Cache as Cache
    participant Orch as Orchestrator
    participant Agents as Agents Server
    
    Server->>Cache: Check Cache
    Cache-->>Server: Cache Miss
    Server->>Orch: Query Patterns
    Orch-->>Server: Patterns
    Server->>Agents: Query Schemas
    Agents-->>Server: Schemas
    Server->>Cache: Store in Cache
    Server->>Server: Use Cached Data
```

## Cache Hit/Miss Handling

### Cache Hit

**Process**:
1. Check cache for key
2. If found and not expired, return cached value
3. Update access time
4. Return immediately

**Performance**: <1ms (in-memory) or <10ms (Redis)

### Cache Miss

**Process**:
1. Check cache for key
2. If not found or expired, query source
3. Store result in cache
4. Return result

**Performance**: Source query time + cache write time

### Cache Stale

**Process**:
1. Check cache for key
2. If found but stale, return cached value
3. Asynchronously refresh from source
4. Update cache in background

**Performance**: Fast response, fresh data on next access

## Cache Consistency

### Consistency Strategies

#### Strategy 1: Eventual Consistency

**Approach**: Accept slight staleness for performance

**Use Cases**:
- Execution patterns (30 min stale acceptable)
- Tool performance (15 min stale acceptable)
- User preferences (1 hour stale acceptable)

#### Strategy 2: Strong Consistency

**Approach**: Always use fresh data

**Use Cases**:
- Entity existence (must be current)
- Critical validation rules
- Security-sensitive data

#### Strategy 3: Version-Based Consistency

**Approach**: Track versions, invalidate on version change

**Use Cases**:
- Schema versions
- Pattern versions
- Configuration versions

## Cache Performance

### Performance Metrics

- **Hit Rate**: Target 80%+ cache hit rate
- **Latency Reduction**: 90%+ reduction vs. source queries
- **Load Reduction**: 80%+ reduction in source queries
- **Memory Usage**: Monitor cache size

### Optimization

- **Key Design**: Use efficient cache keys
- **Size Limits**: Limit cache size to prevent memory issues
- **Eviction Policy**: LRU (Least Recently Used) eviction
- **Compression**: Compress large cached values

## Examples

### Example 1: Tool Schema Cache Hit

**Query**: Validate "create_facility" parameters

**Process**:
1. Check cache: `tool_schema:create_facility`
2. **Cache Hit**: Found, not expired
3. Return cached schema immediately
4. **Latency**: <1ms (vs. 50ms from source)

### Example 2: Pattern Cache Miss

**Query**: Match query against execution patterns

**Process**:
1. Check cache: `execution_pattern:create_shipment`
2. **Cache Miss**: Not found
3. Query orchestrator for patterns
4. Store in cache (30 min TTL)
5. Return patterns
6. **Latency**: 50ms (source) + 1ms (cache write)

### Example 3: Stale Cache with Refresh

**Query**: Get user preferences

**Process**:
1. Check cache: `user_preferences:user_123`
2. **Cache Stale**: Found but expired (1 hour old)
3. Return stale data immediately
4. Asynchronously refresh from source
5. Update cache in background
6. **Latency**: <1ms (vs. 30ms from source)

## Benefits

### Performance
- 90%+ latency reduction for cached data
- Fast response times (<10ms for cached)
- Reduced load on knowledge sources

### Availability
- Knowledge available when sources down
- Graceful degradation with cached data
- Improved system resilience

### Cost
- Reduced API calls to knowledge sources
- Lower database query load
- Reduced network traffic

### User Experience
- Faster query processing
- Consistent responses
- Better system responsiveness

