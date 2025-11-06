# Streaming Support

## Overview

Streaming Support enables the Conversational Server to provide real-time feedback to users during query validation, enrichment, and error anticipation. Instead of waiting for complete processing, users see progress updates as the system works through each step.

## Purpose

Streaming support serves multiple critical functions:

- **Real-Time Feedback**: Show users what's happening in real-time
- **Transparency**: Users see validation and enrichment progress
- **Better UX**: Users don't wait for complete processing
- **Error Visibility**: Show errors as they're detected
- **Interactive Clarification**: Stream clarification questions immediately

## Streaming Architecture

### Server-Sent Events (SSE)

The Conversational Server uses Server-Sent Events (SSE) for streaming:

```mermaid
sequenceDiagram
    participant User
    participant Conv as Conversational Server
    participant Orch as Orchestrator
    
    User->>Conv: Query (SSE Connection)
    Conv->>User: Stream: Validation Started
    Conv->>User: Stream: Checking Parameters
    Conv->>User: Stream: Parameter Complete
    Conv->>User: Stream: Enrichment Started
    Conv->>User: Stream: Enriching Location
    Conv->>User: Stream: Enrichment Complete
    Conv->>User: Stream: Verification Started
    Conv->>User: Stream: Verifying Prerequisites
    Conv->>User: Stream: All Checks Passed
    Conv->>Orch: Enriched Query
    Orch-->>Conv: Execution Results
    Conv->>User: Stream: Complete
```

## Stream Events

### Event Types

#### 1. Validation Events

**Event**: `validation_started`
```json
{
  "event": "validation_started",
  "data": {
    "query": "Create facility in Chicago",
    "timestamp": "2025-01-15T10:00:00Z"
  }
}
```

**Event**: `validation_progress`
```json
{
  "event": "validation_progress",
  "data": {
    "step": "checking_parameters",
    "progress": 50,
    "details": "Found 2 of 3 required parameters"
  }
}
```

**Event**: `validation_complete`
```json
{
  "event": "validation_complete",
  "data": {
    "status": "success",
    "missingParams": ["contractId"],
    "resolvable": ["facilityId"],
    "confidence": 85
  }
}
```

#### 2. Enrichment Events

**Event**: `enrichment_started`
```json
{
  "event": "enrichment_started",
  "data": {
    "query": "Create facility in Chicago",
    "timestamp": "2025-01-15T10:00:01Z"
  }
}
```

**Event**: `enrichment_progress`
```json
{
  "event": "enrichment_progress",
  "data": {
    "step": "resolving_references",
    "progress": 30,
    "details": "Resolved 'Chicago' to 'Chicago, IL'"
  }
}
```

**Event**: `enrichment_complete`
```json
{
  "event": "enrichment_complete",
  "data": {
    "status": "success",
    "enrichments": [
      {
        "parameter": "location",
        "original": "Chicago",
        "enriched": "Chicago, IL",
        "confidence": 90
      }
    ]
  }
}
```

#### 3. Error Anticipation Events

**Event**: `error_anticipation_started`
```json
{
  "event": "error_anticipation_started",
  "data": {
    "query": "Create shipment",
    "timestamp": "2025-01-15T10:00:02Z"
  }
}
```

**Event**: `error_predicted`
```json
{
  "event": "error_predicted",
  "data": {
    "error": "Missing contractId",
    "likelihood": 80,
    "confidence": 88,
    "suggestion": "Provide contractId or create contract first"
  }
}
```

**Event**: `error_anticipation_complete`
```json
{
  "event": "error_anticipation_complete",
  "data": {
    "status": "complete",
    "predictions": [
      {
        "error": "Missing contractId",
        "likelihood": 80,
        "prevented": true
      }
    ]
  }
}
```

#### 4. Clarification Events

**Event**: `clarification_required`
```json
{
  "event": "clarification_required",
  "data": {
    "question": "Which facility would you like to use?",
    "options": ["CWH-001", "CHI-002"],
    "field": "facilityId",
    "required": true
  }
}
```

**Event**: `clarification_received`
```json
{
  "event": "clarification_received",
  "data": {
    "field": "facilityId",
    "value": "CWH-001",
    "timestamp": "2025-01-15T10:00:05Z"
  }
}
```

#### 5. Completion Events

**Event**: `processing_complete`
```json
{
  "event": "processing_complete",
  "data": {
    "status": "success",
    "enrichedQuery": {...},
    "validationResults": {...},
    "confidence": 92,
    "readyForExecution": true
  }
}
```

## Streaming Flow

### Complete Streaming Flow

```mermaid
sequenceDiagram
    participant User
    participant Conv as Conversational Server
    
    User->>Conv: Query (SSE)
    Conv->>User: validation_started
    Conv->>User: validation_progress (25%)
    Conv->>User: validation_progress (50%)
    Conv->>User: validation_progress (75%)
    Conv->>User: validation_complete
    
    Conv->>User: enrichment_started
    Conv->>User: enrichment_progress (33%)
    Conv->>User: enrichment_progress (66%)
    Conv->>User: enrichment_complete
    
    Conv->>User: error_anticipation_started
    Conv->>User: error_predicted (Missing contractId)
    Conv->>User: error_anticipation_complete
    
    alt Needs Clarification
        Conv->>User: clarification_required
        User->>Conv: clarification_received
        Conv->>User: processing_complete
    else Ready
        Conv->>User: processing_complete
    end
```

## Progressive Disclosure

### What Users See

**Phase 1: Validation (0-33%)**
- "Validating query structure..."
- "Checking required parameters..."
- "Parameter validation complete"

**Phase 2: Enrichment (33-66%)**
- "Enriching query with context..."
- "Resolving references..."
- "Applying user preferences..."
- "Enrichment complete"

**Phase 3: Error Anticipation (66-83%)**
- "Analyzing error patterns..."
- "Predicting potential issues..."
- "Error analysis complete"

**Phase 4: Verification (83-100%)**
- "Verifying prerequisites..."
- "Checking data consistency..."
- "All checks passed"

## Interactive Streaming

### Clarification During Streaming

Users can provide input while streaming:

```mermaid
sequenceDiagram
    participant User
    participant Conv as Conversational Server
    
    Conv->>User: Stream: validation_complete
    Conv->>User: Stream: enrichment_started
    Conv->>User: Stream: clarification_required (facilityId)
    
    Note over User: User sees question
    User->>Conv: Provide Answer (facilityId: CWH-001)
    
    Conv->>User: Stream: clarification_received
    Conv->>User: Stream: enrichment_progress (continues)
    Conv->>User: Stream: enrichment_complete
    Conv->>User: Stream: processing_complete
```

## Error Streaming

### Streaming Errors

Errors are streamed immediately as they're detected:

**Event**: `validation_error`
```json
{
  "event": "validation_error",
  "data": {
    "error": "Missing required parameter: contractId",
    "severity": "high",
    "step": "validation",
    "suggestion": "Provide contractId or create contract first"
  }
}
```

**Event**: `enrichment_error`
```json
{
  "event": "enrichment_error",
  "data": {
    "error": "Cannot resolve reference: 'that facility'",
    "severity": "medium",
    "step": "enrichment",
    "suggestion": "Please specify facility ID or name"
  }
}
```

## Performance Considerations

### Streaming Overhead

- **Minimal**: SSE adds <5ms overhead per event
- **Efficient**: Events are small JSON payloads
- **Non-Blocking**: Streaming doesn't block processing

### Optimization

- **Batch Events**: Group related events when possible
- **Throttle Updates**: Limit update frequency (max 10 events/second)
- **Compress Payloads**: Compress large event data
- **Connection Pooling**: Reuse SSE connections

## Benefits

### User Experience
- Real-time feedback keeps users informed
- Progress visibility reduces perceived wait time
- Interactive clarification improves accuracy
- Error visibility enables quick fixes

### Transparency
- Users see what system is doing
- Understand validation and enrichment steps
- See confidence levels and decisions
- Know when clarification is needed

### Debugging
- Stream events help debug issues
- See exactly where processing fails
- Understand decision-making process
- Track performance bottlenecks

