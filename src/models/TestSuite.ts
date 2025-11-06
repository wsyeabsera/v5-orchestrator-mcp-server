import mongoose, { Schema, Document } from 'mongoose';

export interface ITestCase {
  id: string; // Unique within suite (e.g., "tc_001", "tc_002")
  promptId: string; // Reference to TestPrompt
  query: string; // Duplicated from TestPrompt for convenience
  
  // Override expected outcome (optional, uses TestPrompt if not provided)
  expectedOutcome?: {
    success: boolean;
    expectedResults?: any;
    expectedPhases?: string[];
    maxDuration?: number;
  };
  
  // Test case metadata
  metadata?: {
    tags: string[];
    difficulty: 'easy' | 'medium' | 'hard';
    category: string;
    description?: string;
  };
}

export interface ITestSuite extends Document {
  suiteId: string; // Unique identifier (e.g., "suite_20240101_001")
  name: string; // Suite name
  description?: string; // Suite description
  category?: string; // e.g., "general", "facility-ops", "inspection"
  version: string; // Track suite versions (e.g., "v1.0", "v2.1")
  
  testCases: ITestCase[]; // Array of test cases
  
  // Suite metadata
  metadata?: {
    author?: string;
    source?: string; // 'manual', 'imported', 'generated'
    tags?: string[];
  };
  
  createdAt: Date;
  updatedAt: Date;
}

const TestCaseSchema = new Schema<ITestCase>(
  {
    id: {
      type: String,
      required: true,
    },
    promptId: {
      type: String,
      required: true,
      // Indexed via schema.index() below
    },
    query: {
      type: String,
      required: true,
    },
    expectedOutcome: {
      success: Boolean,
      expectedResults: Schema.Types.Mixed,
      expectedPhases: [String],
      maxDuration: Number,
    },
    metadata: {
      tags: [String],
      difficulty: {
        type: String,
        enum: ['easy', 'medium', 'hard'],
      },
      category: String,
      description: String,
    },
  },
  { _id: false }
);

const TestSuiteSchema = new Schema<ITestSuite>(
  {
    suiteId: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    name: {
      type: String,
      required: true,
    },
    description: String,
    category: {
      type: String,
      // Indexed via compound index below
    },
    version: {
      type: String,
      required: true,
      default: 'v1.0',
    },
    testCases: {
      type: [TestCaseSchema],
      required: true,
      default: [],
    },
    metadata: {
      author: String,
      source: String,
      tags: [String],
    },
  },
  {
    timestamps: true,
  }
);

// Indexes
TestSuiteSchema.index({ category: 1, version: 1 });
TestSuiteSchema.index({ 'testCases.promptId': 1 });

export const TestSuite = mongoose.model<ITestSuite>('TestSuite', TestSuiteSchema);

