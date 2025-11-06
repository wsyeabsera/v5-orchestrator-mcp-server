import { Pinecone } from '@pinecone-database/pinecone';
import { config } from '../config.js';
import { logger } from './logger.js';
import { getEmbeddingDimension } from './embeddings.js';

let pineconeClient: Pinecone | null = null;
let pineconeExecutionsIndex: any = null;

/**
 * Initialize Pinecone client
 */
export async function initializePinecone(): Promise<void> {
  if (!config.pineconeApiKey) {
    throw new Error('PINECONE_API_KEY is not configured');
  }

  try {
    pineconeClient = new Pinecone({
      apiKey: config.pineconeApiKey,
    });
    logger.info('[Pinecone] Client initialized successfully');
  } catch (error: any) {
    logger.error('[Pinecone] Error initializing client:', error);
    throw new Error(`Failed to initialize Pinecone: ${error.message}`);
  }
}

/**
 * Get or create Pinecone index for executions
 */
export async function getExecutionsIndex() {
  if (!pineconeClient) {
    await initializePinecone();
  }

  if (!config.pineconeExecutionsIndexName) {
    throw new Error('PINECONE_EXECUTIONS_INDEX_NAME is not configured');
  }

  if (pineconeExecutionsIndex) {
    return pineconeExecutionsIndex;
  }

  try {
    const indexList = await pineconeClient!.listIndexes();
    const indexExists = indexList.indexes?.some(
      (idx: any) => idx.name === config.pineconeExecutionsIndexName
    );

    if (!indexExists) {
      // Create index if it doesn't exist
      const dimension = getEmbeddingDimension();
      logger.info(`[Pinecone] Creating executions index ${config.pineconeExecutionsIndexName} with dimension ${dimension}`);
      await pineconeClient!.createIndex({
        name: config.pineconeExecutionsIndexName,
        dimension: dimension,
        metric: 'cosine',
        spec: {
          serverless: {
            cloud: 'aws',
            region: 'us-east-1',
          },
        },
      });
      
      // Wait for index to be ready
      await new Promise(resolve => setTimeout(resolve, 2000));
    }

    pineconeExecutionsIndex = pineconeClient!.index(config.pineconeExecutionsIndexName);
    logger.info(`[Pinecone] Connected to executions index: ${config.pineconeExecutionsIndexName}`);
    return pineconeExecutionsIndex;
  } catch (error: any) {
    logger.error('[Pinecone] Error getting executions index:', error);
    throw new Error(`Failed to get Pinecone executions index: ${error.message}`);
  }
}

/**
 * Upsert execution embedding into Pinecone
 */
export async function upsertExecutionEmbedding(
  executionId: string,
  embeddings: {
    query?: number[];
    thought?: number[];
    plan?: number[];
    summary?: number[];
    combined?: number[];
  },
  metadata: {
    orchestratorId: string;
    userQuery: string;
    status: 'completed' | 'failed' | 'paused';
    confidence?: number;
    quality?: number;
    startedAt: Date;
    completedAt?: Date;
  }
): Promise<void> {
  try {
    const index = await getExecutionsIndex();
    
    // Store separate embeddings for different parts
    const vectors: any[] = [];
    
    if (embeddings.query) {
      vectors.push({
        id: `${executionId}-query`,
        values: embeddings.query,
        metadata: {
          executionId,
          type: 'query',
          ...metadata,
        },
      });
    }
    
    if (embeddings.thought) {
      vectors.push({
        id: `${executionId}-thought`,
        values: embeddings.thought,
        metadata: {
          executionId,
          type: 'thought',
          ...metadata,
        },
      });
    }
    
    if (embeddings.plan) {
      vectors.push({
        id: `${executionId}-plan`,
        values: embeddings.plan,
        metadata: {
          executionId,
          type: 'plan',
          ...metadata,
        },
      });
    }
    
    if (embeddings.summary) {
      vectors.push({
        id: `${executionId}-summary`,
        values: embeddings.summary,
        metadata: {
          executionId,
          type: 'summary',
          ...metadata,
        },
      });
    }
    
    // Combined embedding for overall search
    if (embeddings.combined) {
      vectors.push({
        id: `${executionId}-combined`,
        values: embeddings.combined,
        metadata: {
          executionId,
          type: 'combined',
          ...metadata,
        },
      });
    }
    
    if (vectors.length > 0) {
      await index.upsert(vectors);
      logger.debug(`[Pinecone] Upserted ${vectors.length} embeddings for execution: ${executionId}`);
    }
  } catch (error: any) {
    logger.error(`[Pinecone] Error upserting execution embedding for ${executionId}:`, error);
    throw error;
  }
}

/**
 * Search for similar executions in Pinecone
 */
export async function searchSimilarExecutions(
  queryEmbedding: number[],
  topK: number = 10,
  filters?: {
    orchestratorId?: string;
    status?: 'completed' | 'failed' | 'paused';
    minConfidence?: number;
    minQuality?: number;
    type?: 'query' | 'thought' | 'plan' | 'summary' | 'combined';
  }
): Promise<Array<{
  executionId: string;
  score: number;
  metadata: any;
}>> {
  try {
    const index = await getExecutionsIndex();
    
    const filter: any = {};
    if (filters?.orchestratorId) {
      filter.orchestratorId = { $eq: filters.orchestratorId };
    }
    if (filters?.status) {
      filter.status = { $eq: filters.status };
    }
    if (filters?.minConfidence) {
      filter.confidence = { $gte: filters.minConfidence };
    }
    if (filters?.minQuality) {
      filter.quality = { $gte: filters.minQuality };
    }
    if (filters?.type) {
      filter.type = { $eq: filters.type };
    }
    
    const queryRequest: any = {
      vector: queryEmbedding,
      topK,
      includeMetadata: true,
    };
    
    if (Object.keys(filter).length > 0) {
      queryRequest.filter = filter;
    }
    
    const queryResponse = await index.query(queryRequest);
    
    const results = (queryResponse.matches || []).map((match: any) => ({
      executionId: match.metadata?.executionId || match.id.split('-')[0],
      score: match.score || 0,
      metadata: match.metadata || {},
    }));
    
    logger.debug(`[Pinecone] Found ${results.length} similar executions`);
    return results;
  } catch (error: any) {
    logger.error('[Pinecone] Error searching similar executions:', error);
    throw error;
  }
}

/**
 * Delete execution embeddings from Pinecone
 */
export async function deleteExecutionEmbedding(executionId: string): Promise<void> {
  try {
    const index = await getExecutionsIndex();
    
    // Delete all embeddings for this execution
    const ids = [
      `${executionId}-query`,
      `${executionId}-thought`,
      `${executionId}-plan`,
      `${executionId}-summary`,
      `${executionId}-combined`,
    ];
    
    await index.deleteMany(ids);
    logger.debug(`[Pinecone] Deleted embeddings for execution: ${executionId}`);
  } catch (error: any) {
    logger.error(`[Pinecone] Error deleting execution embedding for ${executionId}:`, error);
    throw error;
  }
}

