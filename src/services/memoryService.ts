import { ExecutionMemory } from '../models/ExecutionMemory.js';
import { generateEmbedding } from '../utils/embeddings.js';
import { upsertExecutionEmbedding, searchSimilarExecutions } from '../utils/pinecone.js';
import { logger } from '../utils/logger.js';

/**
 * Create a memory from a successful execution
 */
export async function createMemory(
  executionId: string,
  orchestratorId: string,
  category: 'success' | 'pattern' | 'insight' | 'warning',
  title: string,
  description: string,
  query: string,
  result: any,
  summary?: string,
  tags?: string[]
): Promise<string> {
  try {
    logger.info(`[MemoryService] Creating memory: ${title}`);
    
    const memoryId = `memory-${executionId}-${Date.now()}`;
    
    // Generate embedding
    const memoryText = `${title}\n${description}\n${query}\n${summary || ''}`;
    const embedding = await generateEmbedding(memoryText);
    
    // Store in Pinecone
    const embeddingId = `${memoryId}-combined`;
    await upsertExecutionEmbedding(
      memoryId,
      { combined: embedding },
      {
        orchestratorId,
        userQuery: query,
        status: 'completed',
        startedAt: new Date(),
      }
    );
    
    // Create memory document
    const memory = await ExecutionMemory.create({
      memoryId,
      orchestratorId,
      title,
      description,
      query,
      result,
      summary,
      category,
      tags: tags || [],
      confidence: 70, // Default confidence
      performance: {
        successRate: 0,
        avgConfidence: 0,
        avgQuality: 0,
        usageCount: 0,
        effectiveness: 0,
      },
      embeddingId,
    });
    
    logger.info(`[MemoryService] Created memory: ${memoryId}`);
    return memoryId;
  } catch (error: any) {
    logger.error('[MemoryService] Error creating memory:', error);
    throw error;
  }
}

/**
 * Retrieve relevant memories for a query
 */
export async function retrieveMemories(
  query: string,
  orchestratorId: string,
  limit: number = 5,
  filters?: {
    category?: 'success' | 'pattern' | 'insight' | 'warning';
    minConfidence?: number;
    minEffectiveness?: number;
    tags?: string[];
  }
): Promise<any[]> {
  try {
    logger.info(`[MemoryService] Retrieving memories for query: ${query.substring(0, 50)}...`);
    
    // Generate embedding for query
    const queryEmbedding = await generateEmbedding(query);
    
    // Search Pinecone
    const pineconeResults = await searchSimilarExecutions(
      queryEmbedding,
      limit * 2,
      {
        orchestratorId,
        status: 'completed',
        type: 'combined',
      }
    );
    
    // Filter by memory IDs
    const memoryIds = pineconeResults
      .map(r => r.executionId)
      .filter(id => id.startsWith('memory-'));
    
    // Fetch memory documents
    const memoryFilter: any = {
      memoryId: { $in: memoryIds },
      orchestratorId,
    };
    
    if (filters?.category) {
      memoryFilter.category = filters.category;
    }
    if (filters?.minConfidence) {
      memoryFilter.confidence = { $gte: filters.minConfidence };
    }
    if (filters?.minEffectiveness) {
      memoryFilter['performance.effectiveness'] = { $gte: filters.minEffectiveness };
    }
    if (filters?.tags && filters.tags.length > 0) {
      memoryFilter.tags = { $in: filters.tags };
    }
    
    const memories = await ExecutionMemory.find(memoryFilter)
      .sort({ 'performance.effectiveness': -1, lastUsed: -1 })
      .limit(limit);
    
    // Combine with similarity scores
    const memoryMap = new Map(memories.map(m => [m.memoryId, m]));
    const results = pineconeResults
      .filter(r => memoryMap.has(r.executionId))
      .slice(0, limit)
      .map(r => ({
        memory: memoryMap.get(r.executionId)!.toObject(),
        similarity: r.score,
      }));
    
    logger.info(`[MemoryService] Retrieved ${results.length} memories`);
    return results;
  } catch (error: any) {
    logger.error('[MemoryService] Error retrieving memories:', error);
    throw error;
  }
}

/**
 * Update memory effectiveness based on usage
 */
export async function updateMemoryEffectiveness(
  memoryId: string,
  success: boolean,
  confidence?: number,
  quality?: number
): Promise<void> {
  try {
    const memory = await ExecutionMemory.findOne({ memoryId });
    if (!memory) return;
    
    const perf = memory.performance;
    perf.usageCount += 1;
    
    // Update averages
    if (confidence !== undefined) {
      perf.avgConfidence = (perf.avgConfidence * (perf.usageCount - 1) + confidence) / perf.usageCount;
    }
    if (quality !== undefined) {
      perf.avgQuality = (perf.avgQuality * (perf.usageCount - 1) + quality) / perf.usageCount;
    }
    
    // Update success rate
    const currentSuccessCount = perf.successRate * (perf.usageCount - 1) / 100;
    perf.successRate = ((currentSuccessCount + (success ? 1 : 0)) / perf.usageCount) * 100;
    
    // Calculate effectiveness
    perf.effectiveness = (
      perf.successRate * 0.4 +
      perf.avgConfidence * 0.3 +
      perf.avgQuality * 0.3
    );
    
    memory.lastUsed = new Date();
    await memory.save();
    
    logger.debug(`[MemoryService] Updated memory effectiveness: ${memoryId} -> ${perf.effectiveness.toFixed(1)}%`);
  } catch (error: any) {
    logger.error('[MemoryService] Error updating memory effectiveness:', error);
  }
}

