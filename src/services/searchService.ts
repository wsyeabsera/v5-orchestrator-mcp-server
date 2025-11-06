import { generateEmbedding } from '../utils/embeddings.js';
import { searchSimilarExecutions } from '../utils/pinecone.js';
import { OrchestratorExecution } from '../models/OrchestratorExecution.js';
import { logger } from '../utils/logger.js';

export interface SearchFilters {
  orchestratorId?: string;
  status?: 'completed' | 'failed' | 'paused';
  minConfidence?: number;
  minQuality?: number;
  type?: 'query' | 'thought' | 'plan' | 'summary' | 'combined';
}

export interface SimilarExecution {
  executionId: string;
  similarity: number;
  execution: any; // Full execution document
  matchedPart: 'query' | 'thought' | 'plan' | 'summary' | 'combined';
}

/**
 * Find similar executions using semantic search
 */
export async function findSimilarExecutions(
  query: string,
  limit: number = 10,
  filters?: SearchFilters
): Promise<SimilarExecution[]> {
  try {
    logger.info(`[SearchService] Searching for similar executions: ${query.substring(0, 50)}...`);
    
    // Generate embedding for search query
    const queryEmbedding = await generateEmbedding(query);
    
    // Search Pinecone
    const pineconeResults = await searchSimilarExecutions(
      queryEmbedding,
      limit * 2, // Get more results to filter
      filters
    );
    
    // Fetch full execution documents
    const executionIds = [...new Set(pineconeResults.map(r => r.executionId))];
    
    // Filter out invalid ObjectIds (like test IDs)
    const mongoose = await import('mongoose');
    const validExecutionIds = executionIds.filter(id => {
      try {
        return mongoose.Types.ObjectId.isValid(id) && id.length === 24;
      } catch {
        return false;
      }
    });
    
    const executions = validExecutionIds.length > 0
      ? await OrchestratorExecution.find({
          _id: { $in: validExecutionIds },
        })
      : [];
    
    // Create map for quick lookup
    const executionMap = new Map(
      executions.map(e => {
        const id = e._id?.toString() || e.id?.toString() || '';
        return [id, e];
      })
    );
    
    // Combine Pinecone results with execution data
    const results: SimilarExecution[] = [];
    for (const pineconeResult of pineconeResults) {
      const execution = executionMap.get(pineconeResult.executionId);
      if (execution) {
        results.push({
          executionId: pineconeResult.executionId,
          similarity: pineconeResult.score,
          execution: execution.toObject(),
          matchedPart: pineconeResult.metadata?.type || 'combined',
        });
      }
      
      // Stop when we have enough results
      if (results.length >= limit) {
        break;
      }
    }
    
    logger.info(`[SearchService] Found ${results.length} similar executions`);
    return results;
  } catch (error: any) {
    logger.error('[SearchService] Error finding similar executions:', error);
    throw error;
  }
}

/**
 * Find similar successful executions (for few-shot learning)
 */
export async function findSimilarSuccessfulExecutions(
  query: string,
  limit: number = 5,
  orchestratorId?: string
): Promise<SimilarExecution[]> {
  return findSimilarExecutions(query, limit, {
    status: 'completed',
    minConfidence: 70,
    minQuality: 70,
    orchestratorId,
    type: 'combined', // Use combined for best matches
  });
}

/**
 * Find similar failed executions (for failure analysis)
 */
export async function findSimilarFailedExecutions(
  query: string,
  limit: number = 5,
  orchestratorId?: string
): Promise<SimilarExecution[]> {
  return findSimilarExecutions(query, limit, {
    status: 'failed',
    orchestratorId,
    type: 'combined',
  });
}

/**
 * Find similar queries (for query classification)
 */
export async function findSimilarQueries(
  query: string,
  limit: number = 10,
  orchestratorId?: string
): Promise<SimilarExecution[]> {
  return findSimilarExecutions(query, limit, {
    orchestratorId,
    type: 'query', // Search by query only
  });
}

