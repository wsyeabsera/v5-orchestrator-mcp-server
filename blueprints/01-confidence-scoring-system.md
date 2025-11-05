# Confidence Scoring System Blueprint

## Overview

Self-reported confidence scoring system that allows orchestrator agents to report their confidence levels at each phase (thought, plan, execution, summary) and overall. These scores are stored, tracked over time, and used to calibrate model performance.

## Requirements

- Self-reported confidence scores from AI agents (0-100 scale)
- Per-phase confidence tracking (thought, plan, execution, summary)
- Overall execution confidence score
- Confidence calibration tracking (compare reported vs actual outcomes)
- Historical confidence trends per orchestrator/agent config

## Data Model

### ConfidenceScore Model

```typescript
interface ConfidenceScore {
  executionId: ObjectId; // Link to OrchestratorExecution
  orchestratorId: ObjectId;
  
  // Self-reported scores from agents
  scores: {
    thought: number; // 0-100
    plan: number; // 0-100
    execution: number; // 0-100
    summary: number; // 0-100
    overall: number; // 0-100
  };
  
  // Metadata
  reportedAt: Date;
  agentConfigId: string; // Which agent config generated this
  phase: 'thought' | 'plan' | 'execution' | 'summary' | 'completed';
  
  // Calibration tracking
  calibration?: {
    actualOutcome: 'success' | 'failure' | 'partial';
    accuracy: number; // How close was the confidence to actual outcome
    overconfident: boolean; // Was confidence higher than it should be?
    underconfident: boolean; // Was confidence lower than it should be?
  };
  
  createdAt: Date;
  updatedAt: Date;
}
```

## Integration Points

### 1. Orchestrator Pipeline Integration

- Modify `runOrchestratorPipeline` to capture confidence scores from agent responses
- Extract confidence from thought/plan/execute/summary agent outputs
- Store scores after each phase completes

### 2. Agent Response Format

Agents should return confidence scores in their responses:

```typescript
{
  thought: { ...thoughtData },
  confidence: 85, // Self-reported
  reasoning: "High confidence because similar queries succeeded before"
}
```

### 3. Confidence Storage

- Create `ConfidenceScore` model in `src/models/ConfidenceScore.ts`
- Store scores immediately after each phase
- Link to OrchestratorExecution for correlation

## Tools to Create

### `store_confidence_score`
- Store confidence score for an execution phase
- Input: executionId, phase, score, reasoning (optional)
- Output: stored confidence score

### `get_confidence_scores`
- Retrieve confidence scores for an execution or orchestrator
- Input: executionId or orchestratorId, filters
- Output: confidence scores with calibration data

### `analyze_confidence_calibration`
- Analyze how well confidence scores predict actual outcomes
- Input: orchestratorId, dateRange
- Output: calibration metrics (accuracy, overconfidence rate, etc.)

## Metrics to Track

- Average confidence per phase
- Confidence distribution (high/medium/low)
- Calibration accuracy (how well confidence predicts success)
- Overconfidence rate (high confidence but failed)
- Underconfidence rate (low confidence but succeeded)
- Confidence trends over time

## Implementation Files

- `src/models/ConfidenceScore.ts` - Data model
- `src/tools/confidenceTools.ts` - Tools for confidence operations
- `src/utils/confidenceCalibration.ts` - Calibration analysis utilities
- Update `src/utils/orchestratorPipeline.ts` to extract and store confidence scores

