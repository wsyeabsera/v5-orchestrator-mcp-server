import mongoose, { Schema, Document, Types } from 'mongoose';

export interface IOrchestratorExecution extends Document {
  orchestratorId: Types.ObjectId;
  userQuery: string;
  conversationHistory: Array<{
    role: 'user' | 'assistant' | 'system';
    content: string;
  }>;
  thoughtId?: string;
  planId?: string;
  taskId?: string;
  status: 'pending' | 'thought' | 'planning' | 'executing' | 'paused' | 'completed' | 'failed';
  currentStep?: number;
  pendingInputs?: Array<{
    stepId: string;
    field: string;
    description?: string;
  }>;
  results: {
    thought?: any;
    plan?: any;
    execution?: any;
    summary?: string;
    error?: any;
  };
  executionCode?: string;
  executionMessage?: string;
  classification?: {
    category: string;
    complexity: string;
    confidence: number;
  };
  startedAt: Date;
  completedAt?: Date;
  timestamps: {
    thoughtStarted?: Date;
    thoughtCompleted?: Date;
    planStarted?: Date;
    planCompleted?: Date;
    executionStarted?: Date;
    executionCompleted?: Date;
    summaryStarted?: Date;
    summaryCompleted?: Date;
  };
  metrics?: {
    apiCalls?: number;
    tokenUsage?: {
      input?: number;
      output?: number;
      total?: number;
    };
    phaseMetrics?: {
      thought?: { apiCalls?: number; inputTokens?: number; outputTokens?: number };
      plan?: { apiCalls?: number; inputTokens?: number; outputTokens?: number };
      execution?: { apiCalls?: number; inputTokens?: number; outputTokens?: number };
      summary?: { apiCalls?: number; inputTokens?: number; outputTokens?: number };
    };
  };
  createdAt: Date;
  updatedAt: Date;
}

const OrchestratorExecutionSchema = new Schema<IOrchestratorExecution>(
  {
    orchestratorId: {
      type: Schema.Types.ObjectId,
      ref: 'Orchestrator',
      required: true,
      index: true,
    },
    userQuery: {
      type: String,
      required: true,
    },
    conversationHistory: {
      type: [
        {
          role: {
            type: String,
            enum: ['user', 'assistant', 'system'],
            required: true,
          },
          content: {
            type: String,
            required: true,
          },
        },
      ],
      default: [],
    },
    thoughtId: {
      type: String,
    },
    planId: {
      type: String,
    },
    taskId: {
      type: String,
    },
    status: {
      type: String,
      enum: ['pending', 'thought', 'planning', 'executing', 'paused', 'completed', 'failed'],
      default: 'pending',
      index: true,
    },
    currentStep: {
      type: Number,
    },
    pendingInputs: {
      type: [
        {
          stepId: String,
          field: String,
          description: String,
        },
      ],
      default: [],
    },
    results: {
      thought: Schema.Types.Mixed,
      plan: Schema.Types.Mixed,
      execution: Schema.Types.Mixed,
      summary: String,
      error: Schema.Types.Mixed,
    },
    executionCode: {
      type: String,
    },
    executionMessage: {
      type: String,
    },
    classification: {
      category: String,
      complexity: String,
      confidence: Number,
    },
    startedAt: {
      type: Date,
      default: Date.now,
      index: true,
    },
    completedAt: {
      type: Date,
    },
    timestamps: {
      thoughtStarted: Date,
      thoughtCompleted: Date,
      planStarted: Date,
      planCompleted: Date,
      executionStarted: Date,
      executionCompleted: Date,
      summaryStarted: Date,
      summaryCompleted: Date,
    },
    metrics: {
      apiCalls: Number,
      tokenUsage: {
        input: Number,
        output: Number,
        total: Number,
      },
      phaseMetrics: {
        thought: {
          apiCalls: Number,
          inputTokens: Number,
          outputTokens: Number,
        },
        plan: {
          apiCalls: Number,
          inputTokens: Number,
          outputTokens: Number,
        },
        execution: {
          apiCalls: Number,
          inputTokens: Number,
          outputTokens: Number,
        },
        summary: {
          apiCalls: Number,
          inputTokens: Number,
          outputTokens: Number,
        },
      },
    },
  },
  {
    timestamps: true,
  }
);

// Index for querying by orchestrator and status
OrchestratorExecutionSchema.index({ orchestratorId: 1, status: 1 });
OrchestratorExecutionSchema.index({ startedAt: -1 });

export const OrchestratorExecution = mongoose.model<IOrchestratorExecution>(
  'OrchestratorExecution',
  OrchestratorExecutionSchema
);

