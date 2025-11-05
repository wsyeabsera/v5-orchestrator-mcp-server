import mongoose, { Schema, Document, Types } from 'mongoose';

export interface IPerformanceBaseline extends Document {
  name: string;
  description?: string;
  orchestratorId: Types.ObjectId;
  
  metrics: {
    averageSuccessRate: number;
    averageLatency: number;
    averageConfidence: number;
    averageQuality: number;
    averageCost?: number;
  };
  
  sampleSize: number; // Number of executions in baseline
  dateRange: {
    start: Date;
    end: Date;
  };
  
  createdAt: Date;
  updatedAt: Date;
}

const PerformanceBaselineSchema = new Schema<IPerformanceBaseline>(
  {
    name: {
      type: String,
      required: true,
      trim: true,
    },
    description: {
      type: String,
      trim: true,
    },
    orchestratorId: {
      type: Schema.Types.ObjectId,
      ref: 'Orchestrator',
      required: true,
      index: true,
    },
    metrics: {
      averageSuccessRate: {
        type: Number,
        required: true,
        min: 0,
        max: 100,
      },
      averageLatency: {
        type: Number,
        required: true,
      },
      averageConfidence: {
        type: Number,
        required: true,
        min: 0,
        max: 100,
      },
      averageQuality: {
        type: Number,
        required: true,
        min: 0,
        max: 100,
      },
      averageCost: Number,
    },
    sampleSize: {
      type: Number,
      required: true,
      min: 1,
    },
    dateRange: {
      start: {
        type: Date,
        required: true,
      },
      end: {
        type: Date,
        required: true,
      },
    },
  },
  {
    timestamps: true,
  }
);

// Index for querying
PerformanceBaselineSchema.index({ orchestratorId: 1, createdAt: -1 });

export const PerformanceBaseline = mongoose.model<IPerformanceBaseline>(
  'PerformanceBaseline',
  PerformanceBaselineSchema
);

