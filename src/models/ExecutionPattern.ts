import mongoose, { Schema, Document, Types } from 'mongoose';

export interface IExecutionPattern extends Document {
  name: string;
  description?: string;
  patternType: 'success' | 'failure' | 'optimization';
  
  characteristics: {
    queryPattern: string;
    queryCategory?: string;
    orchestratorConfig?: any;
    agentConfigs?: any;
    commonPhases?: string[];
    typicalLatency?: number;
    typicalConfidence?: number;
  };
  
  examples: {
    queries: string[];
    executionIds: Types.ObjectId[];
  };
  
  statistics: {
    occurrenceCount: number;
    successRate: number;
    averageConfidence: number;
    averageLatency: number;
    averageQuality: number;
  };
  
  recommendations?: {
    suggestedConfig?: any;
    suggestedAgentConfigs?: any;
    warnings?: string[];
  };
  
  orchestratorId?: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
  lastSeen: Date;
}

const ExecutionPatternSchema = new Schema<IExecutionPattern>(
  {
    name: { type: String, required: true, unique: true },
    description: String,
    patternType: {
      type: String,
      enum: ['success', 'failure', 'optimization'],
      required: true,
    },
    characteristics: {
      queryPattern: { type: String, required: true },
      queryCategory: String,
      orchestratorConfig: Schema.Types.Mixed,
      agentConfigs: Schema.Types.Mixed,
      commonPhases: [String],
      typicalLatency: Number,
      typicalConfidence: Number,
    },
    examples: {
      queries: [String],
      executionIds: [{ type: Schema.Types.ObjectId, ref: 'OrchestratorExecution' }],
    },
    statistics: {
      occurrenceCount: { type: Number, required: true },
      successRate: { type: Number, required: true },
      averageConfidence: Number,
      averageLatency: Number,
      averageQuality: Number,
    },
    recommendations: {
      suggestedConfig: Schema.Types.Mixed,
      suggestedAgentConfigs: Schema.Types.Mixed,
      warnings: [String],
    },
    orchestratorId: { type: Schema.Types.ObjectId, ref: 'Orchestrator' },
    lastSeen: { type: Date, default: Date.now },
  },
  {
    timestamps: true,
  }
);

ExecutionPatternSchema.index({ orchestratorId: 1, patternType: 1 });
ExecutionPatternSchema.index({ 'characteristics.queryPattern': 1 });

export const ExecutionPattern = mongoose.model<IExecutionPattern>(
  'ExecutionPattern',
  ExecutionPatternSchema
);

