import { generateEmbedding } from '../utils/embeddings.js';
import { searchSimilarExecutions } from '../utils/pinecone.js';
import { OrchestratorExecution } from '../models/OrchestratorExecution.js';
import { PerformanceMetrics } from '../models/PerformanceMetrics.js';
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
 * Find similar successful executions using MongoDB text search (fallback)
 */
async function findSimilarSuccessfulExecutionsMongoDB(
  query: string,
  limit: number = 5,
  orchestratorId?: string
): Promise<SimilarExecution[]> {
  try {
    logger.info(`[SearchService] Using MongoDB fallback search for: ${query.substring(0, 50)}...`);
    
    // Build query filter
    const filter: any = {
      status: 'completed',
    };
    
    if (orchestratorId) {
      filter.orchestratorId = orchestratorId;
    }
    
    // Get successful executions with text matching
    const executions = await OrchestratorExecution.find(filter)
      .sort({ createdAt: -1 })
      .limit(limit * 3); // Get more to filter
    
    // Get PerformanceMetrics for quality/confidence filtering
    const executionIds = executions.map(e => e._id?.toString() || '');
    const metricsMap = new Map();
    
    if (executionIds.length > 0) {
      const metrics = await PerformanceMetrics.find({
        executionId: { $in: executionIds },
      });
      
      for (const metric of metrics) {
        metricsMap.set(metric.executionId.toString(), metric);
      }
    }
    
    // Filter and score by text similarity and quality
    const scored: Array<{ execution: any; score: number }> = [];
    
    const queryLower = query.toLowerCase();
    const queryWords = queryLower.split(/\s+/).filter(w => w.length > 2);
    
    for (const execution of executions) {
      const execId = execution._id?.toString() || '';
      const metrics = metricsMap.get(execId);
      
      // Skip if quality/confidence too low
      if (metrics) {
        const quality = metrics.quality?.outputCompleteness || 0;
        const confidence = metrics.confidence?.overall || 0;
        if (quality < 50 || confidence < 50) {
          continue;
        }
      }
      
      // Calculate simple text similarity
      const userQuery = (execution.userQuery || '').toLowerCase();
      const summary = (execution.results?.summary || '').toLowerCase();
      const combined = `${userQuery} ${summary}`;
      
      let score = 0;
      let matches = 0;
      
      // Count word matches
      for (const word of queryWords) {
        if (combined.includes(word)) {
          matches++;
        }
      }
      
      // Calculate score based on word matches and length similarity
      if (queryWords.length > 0) {
        score = matches / queryWords.length;
      }
      
      // Boost score if query is substring of userQuery
      if (userQuery.includes(queryLower) || queryLower.includes(userQuery)) {
        score = Math.max(score, 0.5);
      }
      
      // Boost score based on quality/confidence
      if (metrics) {
        const qualityBoost = (metrics.quality?.outputCompleteness || 0) / 200; // Max 0.5 boost
        const confidenceBoost = (metrics.confidence?.overall || 0) / 200; // Max 0.5 boost
        score = Math.min(1.0, score + qualityBoost + confidenceBoost);
      }
      
      if (score > 0.1) { // Only include if some similarity
        scored.push({ execution, score });
      }
    }
    
    // Sort by score and take top N
    scored.sort((a, b) => b.score - a.score);
    const topResults = scored.slice(0, limit);
    
    // Convert to SimilarExecution format
    const results: SimilarExecution[] = topResults.map(({ execution, score }) => ({
      executionId: execution._id?.toString() || '',
      similarity: score,
      execution: execution.toObject(),
      matchedPart: 'combined',
    }));
    
    logger.info(`[SearchService] MongoDB fallback found ${results.length} similar executions`);
    return results;
  } catch (error: any) {
    logger.error('[SearchService] Error in MongoDB fallback search:', error);
    return [];
  }
}

/**
 * Find similar successful executions (for few-shot learning)
 */
export async function findSimilarSuccessfulExecutions(
  query: string,
  limit: number = 5,
  orchestratorId?: string,
  options?: {
    useFallback?: boolean; // Use MongoDB fallback if Pinecone fails
    minSimilarity?: number; // Lower threshold for first executions (default: 0.3)
  }
): Promise<SimilarExecution[]> {
  const useFallback = options?.useFallback !== false; // Default true
  const minSimilarity = options?.minSimilarity || 0.3; // Lower threshold
  
  try {
    // Try Pinecone search first
    const pineconeResults = await findSimilarExecutions(query, limit, {
      status: 'completed',
      minConfidence: 50, // Lower threshold
      minQuality: 50, // Lower threshold
      orchestratorId,
      type: 'combined',
    });
    
    // Filter by minimum similarity
    const filtered = pineconeResults.filter(r => r.similarity >= minSimilarity);
    
    if (filtered.length > 0) {
      logger.info(`[SearchService] Found ${filtered.length} similar executions via Pinecone`);
      return filtered.slice(0, limit);
    }
    
    // If no Pinecone results and fallback enabled, use MongoDB
    if (useFallback && filtered.length === 0) {
      logger.info(`[SearchService] No Pinecone results, using MongoDB fallback`);
      const mongoResults = await findSimilarSuccessfulExecutionsMongoDB(query, limit, orchestratorId);
      
      // Filter by minimum similarity (lower threshold for fallback)
      const fallbackFiltered = mongoResults.filter(r => r.similarity >= minSimilarity * 0.7);
      
      if (fallbackFiltered.length > 0) {
        logger.info(`[SearchService] Found ${fallbackFiltered.length} similar executions via MongoDB fallback`);
        return fallbackFiltered.slice(0, limit);
      }
    }
    
    logger.warn(`[SearchService] No similar executions found (Pinecone: ${pineconeResults.length}, fallback: ${useFallback})`);
    return [];
  } catch (error: any) {
    logger.error('[SearchService] Error finding similar successful executions:', error);
    
    // If error and fallback enabled, try MongoDB
    if (useFallback) {
      logger.info(`[SearchService] Error occurred, trying MongoDB fallback`);
      return await findSimilarSuccessfulExecutionsMongoDB(query, limit, orchestratorId);
    }
    
    return [];
  }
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

