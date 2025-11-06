import { generateEmbedding } from '../utils/embeddings.js';
import { upsertExecutionEmbedding } from '../utils/pinecone.js';
import { OrchestratorExecution } from '../models/OrchestratorExecution.js';
import { PerformanceMetrics } from '../models/PerformanceMetrics.js';
import { logger } from '../utils/logger.js';

/**
 * Generate and store embeddings for an execution
 */
export async function generateExecutionEmbeddings(executionId: string): Promise<void> {
  try {
    const execution = await OrchestratorExecution.findById(executionId);
    if (!execution) {
      throw new Error(`Execution not found: ${executionId}`);
    }
    
    logger.info(`[EmbeddingService] Generating embeddings for execution: ${executionId}`);
    
    const embeddings: any = {};
    
    // Generate query embedding
    if (execution.userQuery) {
      embeddings.query = await generateEmbedding(execution.userQuery);
    }
    
    // Generate thought embedding
    if (execution.results?.thought) {
      const thoughtText = typeof execution.results.thought === 'string'
        ? execution.results.thought
        : JSON.stringify(execution.results.thought);
      embeddings.thought = await generateEmbedding(thoughtText);
    }
    
    // Generate plan embedding
    if (execution.results?.plan) {
      const planText = typeof execution.results.plan === 'string'
        ? execution.results.plan
        : JSON.stringify(execution.results.plan);
      embeddings.plan = await generateEmbedding(planText);
    }
    
    // Generate summary embedding
    if (execution.results?.summary) {
      embeddings.summary = await generateEmbedding(execution.results.summary);
    }
    
    // Generate combined embedding (query + summary)
    if (execution.userQuery && execution.results?.summary) {
      const combinedText = `${execution.userQuery}\n\n${execution.results.summary}`;
      embeddings.combined = await generateEmbedding(combinedText);
    }
    
    // Get confidence and quality from PerformanceMetrics if available
    let confidence: number | undefined;
    let quality: number | undefined;
    
    const metrics = await PerformanceMetrics.findOne({
      executionId: execution._id,
    });
    
    if (metrics) {
      confidence = metrics.confidence?.overall;
      quality = metrics.quality?.outputCompleteness;
    }
    
    // Store embeddings in Pinecone
    await upsertExecutionEmbedding(
      executionId,
      embeddings,
      {
        orchestratorId: execution.orchestratorId.toString(),
        userQuery: execution.userQuery,
        status: execution.status === 'completed' ? 'completed' : 
                execution.status === 'failed' ? 'failed' : 'paused',
        confidence,
        quality,
        startedAt: execution.startedAt,
        completedAt: execution.completedAt,
      }
    );
    
    logger.info(`[EmbeddingService] Successfully generated and stored embeddings for execution: ${executionId}`, {
      executionId,
      embeddingsGenerated: Object.keys(embeddings).length,
      hasQuery: !!embeddings.query,
      hasThought: !!embeddings.thought,
      hasPlan: !!embeddings.plan,
      hasSummary: !!embeddings.summary,
      hasCombined: !!embeddings.combined,
    });
  } catch (error: any) {
    logger.error(`[EmbeddingService] Error generating embeddings for execution ${executionId}:`, {
      executionId,
      error: error.message,
      stack: error.stack,
      errorName: error.name,
    });
    // Don't throw - embedding generation is non-critical
    // This allows execution to continue even if embeddings fail
  }
}

