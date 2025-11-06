# Confidence Scoring

## Overview

Confidence Scoring is a critical mechanism that quantifies the reliability and certainty of decisions made by the Conversational Server. Every validation, enrichment, error prediction, and classification decision is assigned a confidence score that guides how the system proceeds.

## Purpose

Confidence scoring enables the Conversational Server to:

- **Make Informed Decisions**: Know when to proceed vs. when to ask for clarification
- **Prioritize Actions**: Focus on high-confidence validations and enrichments
- **Handle Uncertainty**: Gracefully degrade when confidence is low
- **Improve Over Time**: Learn from confidence accuracy and adjust thresholds
- **Provide Transparency**: Give users visibility into system certainty

## Confidence Score Scale

### Score Range: 0-100

- **90-100**: Very High Confidence
  - Decision is highly reliable
  - Proceed with automatic processing
  - Minimal risk of error

- **70-89**: High Confidence
  - Decision is reliable
  - Proceed with standard processing
  - Low risk of error

- **50-69**: Medium Confidence
  - Decision has moderate reliability
  - Proceed with caution
  - Apply fallback strategies
  - Consider requesting confirmation

- **30-49**: Low Confidence
  - Decision has low reliability
  - Request user confirmation
  - Apply conservative strategies
  - High risk of error

- **0-29**: Very Low Confidence
  - Decision is unreliable
  - Always request clarification
  - Use default/fallback behaviors
  - Do not proceed automatically

## Types of Confidence Scores

### 1. Validation Confidence

**What**: Confidence in validation decisions (parameter completeness, correctness, etc.)

**Factors**:
- Schema match quality
- Pattern match strength
- Historical validation accuracy
- Parameter completeness

**Example**:
```json
{
  "validation": {
    "parameterCompleteness": 85,
    "parameterCorrectness": 92,
    "schemaCompliance": 88,
    "overall": 88
  }
}
```

**Usage**:
- High (70+): Proceed with validation
- Medium (50-69): Validate with fallback
- Low (<50): Request clarification

### 2. Enrichment Confidence

**What**: Confidence in enrichment decisions (inferred parameters, resolved references, etc.)

**Factors**:
- Reference resolution certainty
- Pattern match quality
- User preference strength
- Historical enrichment success

**Example**:
```json
{
  "enrichment": {
    "referenceResolution": 78,
    "parameterInference": 82,
    "preferenceApplication": 90,
    "overall": 83
  }
}
```

**Usage**:
- High (70+): Apply enrichment automatically
- Medium (50-69): Apply with user confirmation
- Low (<50): Ask user before enriching

### 3. Error Prediction Confidence

**What**: Confidence in error predictions (likelihood of failure, risk assessment)

**Factors**:
- Pattern match strength
- Historical failure rate
- Similar query outcomes
- Risk factor alignment

**Example**:
```json
{
  "errorPrediction": {
    "failureLikelihood": 75,
    "patternMatch": 88,
    "riskAssessment": 82,
    "overall": 82
  }
}
```

**Usage**:
- High (70+): Apply preventive measures
- Medium (50-69): Warn user, suggest fixes
- Low (<50): Monitor but don't prevent

### 4. Classification Confidence

**What**: Confidence in query classification (category, complexity)

**Factors**:
- Pattern match strength
- Similar query agreement
- Query clarity
- Historical classification accuracy

**Example**:
```json
{
  "classification": {
    "category": 92,
    "complexity": 85,
    "overall": 88
  }
}
```

**Usage**:
- High (70+): Apply category-specific rules
- Medium (50-69): Apply with general fallback
- Low (<50): Use general validation

### 5. Fulfillment Confidence

**What**: Confidence in fulfillment verification (prerequisites met, data exists)

**Factors**:
- Data existence certainty
- Relationship validation strength
- Dependency completeness
- Consistency check results

**Example**:
```json
{
  "fulfillment": {
    "prerequisiteCheck": 95,
    "dataExistence": 100,
    "relationshipValidation": 88,
    "overall": 94
  }
}
```

**Usage**:
- High (70+): Proceed to execution
- Medium (50-69): Verify with user
- Low (<50): Request prerequisite creation

## Confidence Calculation Methods

### Method 1: Weighted Average

Combine multiple confidence factors with weights:

```typescript
confidence = (
  factor1 * weight1 +
  factor2 * weight2 +
  factor3 * weight3
) / (weight1 + weight2 + weight3)
```

**Example**:
- Schema match: 90 (weight: 0.4)
- Pattern match: 85 (weight: 0.3)
- Historical accuracy: 88 (weight: 0.3)
- Overall: (90*0.4 + 85*0.3 + 88*0.3) = 87.9

### Method 2: Minimum Threshold

Use minimum of all factors (conservative):

```typescript
confidence = Math.min(factor1, factor2, factor3)
```

**Use Case**: When all factors must be high

### Method 3: Maximum Confidence

Use maximum of all factors (optimistic):

```typescript
confidence = Math.max(factor1, factor2, factor3)
```

**Use Case**: When any strong indicator is sufficient

### Method 4: Pattern-Based

Use historical pattern success rates:

```typescript
confidence = patternSuccessRate * patternMatchStrength
```

**Use Case**: When strong pattern matches exist

## Confidence Thresholds

### Decision Thresholds

Different actions have different confidence thresholds:

#### Automatic Processing
- **Threshold**: 70+
- **Action**: Proceed automatically
- **Risk**: Low

#### Confirmation Required
- **Threshold**: 50-69
- **Action**: Request user confirmation
- **Risk**: Medium

#### Clarification Required
- **Threshold**: <50
- **Action**: Request clarification
- **Risk**: High

### Adaptive Thresholds

Thresholds can adapt based on:

- **Query Complexity**: Lower threshold for simple queries
- **User Preferences**: User may prefer more/less automation
- **Historical Accuracy**: Adjust based on past confidence accuracy
- **Risk Tolerance**: System-wide or per-user settings

## Confidence Calibration

### Calibration Process

1. **Track Predictions**: Record confidence scores for all decisions
2. **Track Outcomes**: Record actual outcomes (success/failure)
3. **Compare**: Compare predicted confidence vs. actual accuracy
4. **Adjust**: Calibrate confidence calculation to match reality

### Calibration Metrics

- **Calibration Error**: Difference between predicted and actual accuracy
- **Overconfidence**: System is too confident (predicts 90%, actual 70%)
- **Underconfidence**: System is too cautious (predicts 50%, actual 80%)

### Continuous Calibration

- Recalibrate weekly based on recent data
- Adjust weights in confidence calculation
- Update thresholds based on accuracy
- Learn from calibration errors

## Using Confidence Scores

### In Validation

```mermaid
flowchart TD
    Validate[Validate Query] --> Score[Calculate Confidence]
    Score --> High{Confidence<br/>>= 70?}
    High -->|Yes| Auto[Auto-Process]
    High -->|No| Medium{Confidence<br/>>= 50?}
    Medium -->|Yes| Confirm[Request Confirmation]
    Medium -->|No| Clarify[Request Clarification]
```

### In Enrichment

- **High Confidence (70+)**: Apply enrichment automatically
- **Medium Confidence (50-69)**: Show enrichment preview, ask for approval
- **Low Confidence (<50)**: Ask user before enriching

### In Error Prediction

- **High Confidence (70+)**: Apply preventive measures automatically
- **Medium Confidence (50-69)**: Warn user, suggest fixes
- **Low Confidence (<50)**: Monitor but don't prevent

## Confidence Aggregation

### Multi-Factor Confidence

When multiple confidence scores exist, aggregate them:

```typescript
overallConfidence = (
  validationConfidence * 0.3 +
  enrichmentConfidence * 0.2 +
  errorPredictionConfidence * 0.3 +
  fulfillmentConfidence * 0.2
)
```

### Confidence Propagation

Confidence scores propagate through the pipeline:

- **High validation confidence** → Higher enrichment confidence
- **High enrichment confidence** → Higher fulfillment confidence
- **Low confidence at any stage** → Lower overall confidence

## Examples

### Example 1: High Confidence Validation

**Query**: "Create facility CWH-001 in Chicago, IL"

**Validation Confidence**:
- Schema match: 95
- Parameter completeness: 100
- Pattern match: 92
- **Overall: 96**

**Decision**: Proceed automatically (above 70 threshold)

### Example 2: Medium Confidence Enrichment

**Query**: "Create facility in Chicago"

**Enrichment Confidence**:
- Reference resolution: N/A
- Parameter inference: 65 (location format)
- Preference application: 70
- **Overall: 68**

**Decision**: Show enrichment preview, ask for approval (50-69 range)

### Example 3: Low Confidence Error Prediction

**Query**: "Create shipment" (very ambiguous)

**Error Prediction Confidence**:
- Pattern match: 35 (weak match)
- Historical failure rate: 40
- Risk assessment: 30
- **Overall: 35**

**Decision**: Request clarification before proceeding (<50 threshold)

## Benefits

### Improved Decision Making
- System knows when it's certain vs. uncertain
- Appropriate actions based on confidence level
- Better resource allocation

### User Trust
- Transparency in system certainty
- Users understand when system is confident
- Better user experience with appropriate confirmations

### Continuous Improvement
- Track confidence accuracy
- Calibrate over time
- Learn from mistakes

### Risk Management
- High confidence: Proceed automatically
- Low confidence: Request confirmation
- Appropriate risk mitigation

