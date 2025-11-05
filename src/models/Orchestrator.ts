import mongoose, { Schema, Document } from 'mongoose';

export interface IOrchestrator extends Document {
  name: string;
  description?: string;
  status?: string;
  config?: Record<string, any>;
  createdAt: Date;
  updatedAt: Date;
}

const OrchestratorSchema = new Schema<IOrchestrator>(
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
    status: {
      type: String,
      trim: true,
    },
    config: {
      type: Schema.Types.Mixed,
      default: {},
    },
  },
  {
    timestamps: true,
  }
);

export const Orchestrator = mongoose.model<IOrchestrator>('Orchestrator', OrchestratorSchema);

