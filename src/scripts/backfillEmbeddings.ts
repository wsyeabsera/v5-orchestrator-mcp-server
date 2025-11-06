import mongoose from 'mongoose';
import { config } from '../config.js';
import { connectDB } from '../db.js';
import { OrchestratorExecution } from '../models/OrchestratorExecution.js';
import { generateExecutionEmbeddings } from '../services/embeddingService.js';

async function backfillEmbeddings() {
  try {
    await connectDB(config.mongoUri);
    
    const executions = await OrchestratorExecution.find({
      status: { $in: ['completed', 'failed'] },
    });
    
    console.log(`Found ${executions.length} executions to backfill`);
    
    for (const execution of executions) {
      try {
        const executionId = execution._id?.toString() || execution.id?.toString();
        if (!executionId) {
          console.error(`✗ Execution missing ID, skipping`);
          continue;
        }
        console.log(`Processing execution ${executionId}...`);
        await generateExecutionEmbeddings(executionId);
        console.log(`✓ Completed execution ${executionId}`);
      } catch (error: any) {
        const executionId = execution._id?.toString() || execution.id?.toString() || 'unknown';
        console.error(`✗ Failed execution ${executionId}:`, error.message);
      }
    }
    
    console.log('Backfill complete!');
    await mongoose.connection.close();
    process.exit(0);
  } catch (error: any) {
    console.error('Backfill failed:', error);
    await mongoose.connection.close();
    process.exit(1);
  }
}

backfillEmbeddings();

