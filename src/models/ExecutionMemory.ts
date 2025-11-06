import mongoose, { Schema, Document, Types } from 'mongoose';

export interface IExecutionMemory extends Document {
  memoryId: string; // Unique memory ID
  orchestratorId: Types.ObjectId;
  
  // Memory content
  title: string;
  description: string;
  query: string; // Original query
  result: any; // Successful result
  summary?: string;
  
  // Memory metadata
  category: 'success' | 'pattern' | 'insight' | 'warning';
  tags: string[];
  confidence: number; // How reliable is this memory
  
  // Performance data
  performance: {
    successRate: number;
    avgConfidence: number;
    avgQuality: number;
    usageCount: number; // How many times this memory was used
    effectiveness: number; // How effective was this memory (0-100)
  };
  
  // Context
  context: {
    agentConfigs?: any;
    orchestratorConfig?: any;
    phase?: 'thought' | 'plan' | 'execution' | 'summary';
  };
  
  // Embedding reference
  embeddingId?: string; // Pinecone ID
  
  createdAt: Date;
  updatedAt: Date;
  lastUsed: Date;
}

const ExecutionMemorySchema = new Schema<IExecutionMemory>(
  {
    memoryId: { type: String, required: true, unique: true },
    orchestratorId: { type: Schema.Types.ObjectId, ref: 'Orchestrator', required: true },
    title: { type: String, required: true },
    description: { type: String, required: true },
    query: { type: String, required: true },
    result: { type: Schema.Types.Mixed, required: true },
    summary: String,
    category: {
      type: String,
      enum: ['success', 'pattern', 'insight', 'warning'],
      required: true,
    },
    tags: [String],
    confidence: { type: Number, min: 0, max: 100, default: 70 },
    performance: {
      successRate: { type: Number, min: 0, max: 100, default: 0 },
      avgConfidence: { type: Number, min: 0, max: 100, default: 0 },
      avgQuality: { type: Number, min: 0, max: 100, default: 0 },
      usageCount: { type: Number, default: 0 },
      effectiveness: { type: Number, min: 0, max: 100, default: 0 },
    },
    context: {
      agentConfigs: Schema.Types.Mixed,
      orchestratorConfig: Schema.Types.Mixed,
      phase: String,
    },
    embeddingId: String,
    lastUsed: { type: Date, default: Date.now },
  },
  {
    timestamps: true,
  }
);

ExecutionMemorySchema.index({ orchestratorId: 1, category: 1 });
ExecutionMemorySchema.index({ tags: 1 });
ExecutionMemorySchema.index({ 'performance.effectiveness': -1 });
ExecutionMemorySchema.index({ lastUsed: -1 });

export const ExecutionMemory = mongoose.model<IExecutionMemory>(
  'ExecutionMemory',
  ExecutionMemorySchema
);

