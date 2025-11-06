import mongoose, { Schema, Document, Types } from 'mongoose';

export interface ITestCaseResult {
  testCaseId: string; // Reference to TestSuite test case ID
  promptId: string; // Reference to TestPrompt
  executionId?: Types.ObjectId; // Link to OrchestratorExecution
  
  status: 'passed' | 'failed' | 'error' | 'timeout';
  confidence?: number; // Overall confidence score from execution
  
  metrics: {
    latency: number; // Total execution time in ms
    phaseLatencies?: {
      thought?: number;
      plan?: number;
      execution?: number;
      summary?: number;
    };
    tokenUsage?: number;
    cost?: number;
  };
  
  actualOutcome: {
    success: boolean;
    executionCode: string; // 'success', 'failure', 'error', 'timeout'
    executionMessage?: string;
    results?: any; // Actual execution results
  };
  
  comparison?: {
    matchesExpected: boolean;
    differences?: any; // What differed from expected
    phaseDifferences?: {
      thought?: string;
      plan?: string;
      execution?: string;
      summary?: string;
    };
  };
  
  userInputsProvided?: number; // Count of user input interactions
  userInputsRequired?: number; // Count of times user input was needed
  userInputInteractions?: Array<{
    stepId: string;
    field: string;
    providedAt: Date;
  }>;
  
  error?: {
    message: string;
    stack?: string;
    phase?: string; // Which phase failed
  };
  
  startedAt: Date;
  completedAt?: Date;
}

export interface ITestRun extends Document {
  runId: string; // Unique identifier
  suiteId?: string; // Reference to TestSuite (if suite execution)
  suiteVersion?: string; // Suite version at time of execution
  orchestratorId: Types.ObjectId; // Reference to Orchestrator
  
  // Execution configuration
  config?: {
    parallel?: boolean;
    maxConcurrent?: number;
    timeout?: number;
    continueOnError?: boolean;
  };
  
  startedAt: Date;
  completedAt?: Date;
  status: 'running' | 'completed' | 'failed' | 'cancelled';
  
  results: ITestCaseResult[]; // Array of test case results
  
  summary: {
    total: number;
    passed: number;
    failed: number;
    error: number;
    timeout: number;
    successRate: number; // Percentage
    averageConfidence: number;
    averageLatency: number;
    totalLatency: number;
    minLatency: number;
    maxLatency: number;
  };
  
  baseline?: {
    baselineRunId: Types.ObjectId; // Compare against this run
    improvement: number; // Percentage improvement
    regression: boolean; // Did performance get worse?
    delta?: {
      successRate: number;
      averageLatency: number;
      averageConfidence: number;
    };
  };
  
  createdAt: Date;
  updatedAt: Date;
}

const TestCaseResultSchema = new Schema<ITestCaseResult>(
  {
    testCaseId: {
      type: String,
      required: true,
    },
    promptId: {
      type: String,
      required: true,
      // Indexed via parent schema if needed
    },
    executionId: {
      type: Schema.Types.ObjectId,
      // No ref needed - we don't populate this field, and ref causes duplicate index warnings
      // This is just a reference ID for linking to OrchestratorExecution documents
    },
    status: {
      type: String,
      enum: ['passed', 'failed', 'error', 'timeout'],
      required: true,
    },
    confidence: Number,
    metrics: {
      latency: { type: Number, required: true },
      phaseLatencies: {
        thought: Number,
        plan: Number,
        execution: Number,
        summary: Number,
      },
      tokenUsage: Number,
      cost: Number,
    },
    actualOutcome: {
      success: { type: Boolean, required: true },
      executionCode: { type: String, required: true },
      executionMessage: String,
      results: Schema.Types.Mixed,
    },
    comparison: {
      matchesExpected: Boolean,
      differences: Schema.Types.Mixed,
      phaseDifferences: {
        thought: String,
        plan: String,
        execution: String,
        summary: String,
      },
    },
    userInputsProvided: Number,
    userInputsRequired: Number,
    userInputInteractions: [{
      stepId: String,
      field: String,
      providedAt: Date,
    }],
    error: {
      message: String,
      stack: String,
      phase: String,
    },
    startedAt: { type: Date, required: true },
    completedAt: Date,
  },
  { _id: false }
);

const TestRunSchema = new Schema<ITestRun>(
  {
    runId: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    suiteId: {
      type: String,
      index: true,
    },
    suiteVersion: String,
    orchestratorId: {
      type: Schema.Types.ObjectId,
      ref: 'Orchestrator',
      required: true,
      index: true,
    },
    config: {
      parallel: Boolean,
      maxConcurrent: Number,
      timeout: Number,
      continueOnError: Boolean,
    },
    startedAt: {
      type: Date,
      required: true,
      default: Date.now,
      index: true,
    },
    completedAt: Date,
    status: {
      type: String,
      enum: ['running', 'completed', 'failed', 'cancelled'],
      default: 'running',
      index: true,
    },
    results: {
      type: [TestCaseResultSchema],
      default: [],
    },
    summary: {
      total: { type: Number, default: 0 },
      passed: { type: Number, default: 0 },
      failed: { type: Number, default: 0 },
      error: { type: Number, default: 0 },
      timeout: { type: Number, default: 0 },
      successRate: { type: Number, default: 0 },
      averageConfidence: { type: Number, default: 0 },
      averageLatency: { type: Number, default: 0 },
      totalLatency: { type: Number, default: 0 },
      minLatency: { type: Number, default: 0 },
      maxLatency: { type: Number, default: 0 },
    },
    baseline: {
      baselineRunId: { type: Schema.Types.ObjectId, ref: 'TestRun' },
      improvement: Number,
      regression: Boolean,
      delta: {
        successRate: Number,
        averageLatency: Number,
        averageConfidence: Number,
      },
    },
  },
  {
    timestamps: true,
  }
);

// Indexes
TestRunSchema.index({ orchestratorId: 1, status: 1 });
TestRunSchema.index({ suiteId: 1, startedAt: -1 });
TestRunSchema.index({ startedAt: -1 });

export const TestRun = mongoose.model<ITestRun>('TestRun', TestRunSchema);

