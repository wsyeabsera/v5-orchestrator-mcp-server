import mongoose, { Schema, Document, Types } from 'mongoose';

export interface IConfidenceScore extends Document {
  executionId: Types.ObjectId;
  orchestratorId: Types.ObjectId;
  
  // Self-reported scores from agents (0-100)
  scores: {
    thought?: number;
    plan?: number;
    execution?: number;
    summary?: number;
    overall?: number;
  };
  
  // Metadata
  reportedAt: Date;
  agentConfigId?: string; // Which agent config generated this
  phase: 'thought' | 'plan' | 'execution' | 'summary' | 'completed';
  
  // Calibration tracking
  calibration?: {
    actualOutcome?: 'success' | 'failure' | 'partial';
    accuracy?: number; // How close was the confidence to actual outcome
    overconfident?: boolean; // Was confidence higher than it should be?
    underconfident?: boolean; // Was confidence lower than it should be?
  };
  
  // Optional reasoning from agent
  reasoning?: string;
  
  createdAt: Date;
  updatedAt: Date;
}

const ConfidenceScoreSchema = new Schema<IConfidenceScore>(
  {
    executionId: {
      type: Schema.Types.ObjectId,
      ref: 'OrchestratorExecution',
      required: true,
      index: true,
    },
    orchestratorId: {
      type: Schema.Types.ObjectId,
      ref: 'Orchestrator',
      required: true,
      index: true,
    },
    scores: {
      thought: {
        type: Number,
        min: 0,
        max: 100,
      },
      plan: {
        type: Number,
        min: 0,
        max: 100,
      },
      execution: {
        type: Number,
        min: 0,
        max: 100,
      },
      summary: {
        type: Number,
        min: 0,
        max: 100,
      },
      overall: {
        type: Number,
        min: 0,
        max: 100,
      },
    },
    reportedAt: {
      type: Date,
      default: Date.now,
      index: true,
    },
    agentConfigId: {
      type: String,
    },
    phase: {
      type: String,
      enum: ['thought', 'plan', 'execution', 'summary', 'completed'],
      required: true,
      index: true,
    },
    calibration: {
      actualOutcome: {
        type: String,
        enum: ['success', 'failure', 'partial'],
      },
      accuracy: {
        type: Number,
        min: 0,
        max: 100,
      },
      overconfident: {
        type: Boolean,
      },
      underconfident: {
        type: Boolean,
      },
    },
    reasoning: {
      type: String,
    },
  },
  {
    timestamps: true,
  }
);

// Indexes for querying
ConfidenceScoreSchema.index({ executionId: 1, phase: 1 });
ConfidenceScoreSchema.index({ orchestratorId: 1, reportedAt: -1 });
ConfidenceScoreSchema.index({ phase: 1, reportedAt: -1 });

export const ConfidenceScore = mongoose.model<IConfidenceScore>(
  'ConfidenceScore',
  ConfidenceScoreSchema
);

