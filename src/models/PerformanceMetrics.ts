import mongoose, { Schema, Document, Types } from 'mongoose';

export interface IPerformanceMetrics extends Document {
  executionId: Types.ObjectId;
  orchestratorId: Types.ObjectId;
  agentConfigId?: string; // Which agent config was used
  
  // Execution metrics
  execution: {
    status: 'success' | 'failure' | 'timeout' | 'error';
    latency: {
      total: number; // Total execution time in ms
      thought?: number;
      plan?: number;
      execution?: number;
      summary?: number;
    };
  };
  
  // Resource usage
  resources: {
    tokenUsage?: {
      input?: number;
      output?: number;
      total?: number;
    };
    apiCalls?: number;
    cost?: number; // Estimated cost in USD
  };
  
  // Quality metrics (0-100)
  quality: {
    outputCompleteness?: number; // How complete is the output?
    outputRelevance?: number; // How relevant is the output?
    outputAccuracy?: number; // If ground truth available
    phaseQuality?: {
      thought?: number;
      plan?: number;
      execution?: number;
      summary?: number;
    };
  };
  
  // Confidence metrics (linked to ConfidenceScore)
  confidence: {
    thought?: number;
    plan?: number;
    execution?: number;
    summary?: number;
    overall?: number;
  };
  
  // Context
  timestamp: Date;
  orchestratorVersion?: string; // Track orchestrator config version
  agentConfigVersion?: string; // Track agent config version
  
  createdAt: Date;
  updatedAt: Date;
}

const PerformanceMetricsSchema = new Schema<IPerformanceMetrics>(
  {
    executionId: {
      type: Schema.Types.ObjectId,
      ref: 'OrchestratorExecution',
      required: true,
      // Indexed via schema.index() below
    },
    orchestratorId: {
      type: Schema.Types.ObjectId,
      ref: 'Orchestrator',
      required: true,
      index: true,
    },
    agentConfigId: {
      type: String,
      index: true,
    },
    execution: {
      status: {
        type: String,
        enum: ['success', 'failure', 'timeout', 'error'],
        required: true,
      },
      latency: {
        total: {
          type: Number,
          required: true,
        },
        thought: Number,
        plan: Number,
        execution: Number,
        summary: Number,
      },
    },
    resources: {
      tokenUsage: {
        input: Number,
        output: Number,
        total: Number,
      },
      apiCalls: Number,
      cost: Number,
    },
    quality: {
      outputCompleteness: {
        type: Number,
        min: 0,
        max: 100,
      },
      outputRelevance: {
        type: Number,
        min: 0,
        max: 100,
      },
      outputAccuracy: {
        type: Number,
        min: 0,
        max: 100,
      },
      phaseQuality: {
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
      },
    },
    confidence: {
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
    timestamp: {
      type: Date,
      default: Date.now,
      index: true,
    },
    orchestratorVersion: String,
    agentConfigVersion: String,
  },
  {
    timestamps: true,
  }
);

// Indexes for querying
PerformanceMetricsSchema.index({ executionId: 1 });
PerformanceMetricsSchema.index({ orchestratorId: 1, timestamp: -1 });
PerformanceMetricsSchema.index({ agentConfigId: 1, timestamp: -1 });
PerformanceMetricsSchema.index({ timestamp: -1 });

export const PerformanceMetrics = mongoose.model<IPerformanceMetrics>(
  'PerformanceMetrics',
  PerformanceMetricsSchema
);

