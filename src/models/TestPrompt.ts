import mongoose, { Schema, Document } from 'mongoose';

export interface ITestPrompt extends Document {
  promptId: string; // Unique identifier (e.g., "prompt_20240101_001")
  query: string; // The user prompt/query
  name?: string; // Optional name/description
  description?: string; // Detailed description
  
  // Categorization
  categories: string[]; // e.g., ['facility-ops', 'inspection', 'compliance']
  tags: string[]; // Additional tags for filtering
  version: string; // Version identifier (e.g., "v1.0", "v2.1")
  
  // Expected outcomes (optional)
  expectedOutcome?: {
    success: boolean; // Expected success status
    expectedPhases?: string[]; // Expected phases: ['thought', 'plan', 'execution', 'summary']
    maxDuration?: number; // Maximum expected execution time in ms
    expectedResults?: any; // Optional expected results structure
  };
  
  // User inputs for automated testing (static configuration)
  userInputs?: Array<{
    stepId?: string; // Optional: specific step, or applies to any step
    field: string; // Field name that needs input
    value: any; // Value to provide
    description?: string; // Description of what this input is for
    order?: number; // Order for sequential inputs (1, 2, 3...)
  }>;
  
  // Metadata
  metadata?: {
    difficulty?: 'easy' | 'medium' | 'hard';
    priority?: 'low' | 'medium' | 'high';
    source?: string; // 'user', 'synthetic', 'production', 'manual'
    domain?: string; // Business domain (e.g., 'facility-management')
    author?: string; // Who created this prompt
  };
  
  // Execution statistics (updated after runs)
  stats?: {
    executionCount: number; // Total number of times executed
    successCount: number; // Number of successful executions
    failureCount: number; // Number of failed executions
    averageLatency: number; // Average execution time in ms
    lastExecutedAt?: Date; // Last execution timestamp
    lastExecutionId?: string; // Last execution ID
  };
  
  createdAt: Date;
  updatedAt: Date;
}

const TestPromptSchema = new Schema<ITestPrompt>(
  {
    promptId: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    query: {
      type: String,
      required: true,
      index: true, // For text search
    },
    name: String,
    description: String,
    categories: {
      type: [String],
      required: true,
      default: [],
      // Indexed separately below (can't index parallel arrays together)
    },
    tags: {
      type: [String],
      required: true,
      default: [],
      // Indexed separately below (can't index parallel arrays together)
    },
    version: {
      type: String,
      required: true,
      default: 'v1.0',
    },
    expectedOutcome: {
      success: Boolean,
      expectedPhases: [String],
      maxDuration: Number,
      expectedResults: Schema.Types.Mixed,
    },
    userInputs: [{
      stepId: String,
      field: { type: String, required: true },
      value: Schema.Types.Mixed,
      description: String,
      order: Number,
    }],
    metadata: {
      difficulty: {
        type: String,
        enum: ['easy', 'medium', 'hard'],
      },
      priority: {
        type: String,
        enum: ['low', 'medium', 'high'],
      },
      source: String,
      domain: String,
      author: String,
    },
    stats: {
      executionCount: { type: Number, default: 0 },
      successCount: { type: Number, default: 0 },
      failureCount: { type: Number, default: 0 },
      averageLatency: { type: Number, default: 0 },
      lastExecutedAt: Date,
      lastExecutionId: String,
    },
  },
  {
    timestamps: true,
  }
);

// Indexes for efficient querying
// Note: Can't index parallel arrays (categories and tags together)
TestPromptSchema.index({ categories: 1 });
TestPromptSchema.index({ tags: 1 });
TestPromptSchema.index({ version: 1 });
TestPromptSchema.index({ 'metadata.difficulty': 1 });
TestPromptSchema.index({ 'stats.lastExecutedAt': -1 });

export const TestPrompt = mongoose.model<ITestPrompt>('TestPrompt', TestPromptSchema);

