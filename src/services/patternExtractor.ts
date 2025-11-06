import { OrchestratorExecution } from '../models/OrchestratorExecution.js';
import { PerformanceMetrics } from '../models/PerformanceMetrics.js';
import { generateEmbedding } from '../utils/embeddings.js';
import { logger } from '../utils/logger.js';

export interface ExecutionPattern {
  name: string;
  description?: string;
  patternType: 'success' | 'failure' | 'optimization';
  
  characteristics: {
    queryPattern: string; // Semantic pattern
    queryCategory?: string;
    orchestratorConfig?: any;
    agentConfigs?: any;
    commonPhases?: string[];
    typicalLatency?: number;
    typicalConfidence?: number;
  };
  
  examples: {
    queries: string[];
    executionIds: string[];
  };
  
  statistics: {
    occurrenceCount: number;
    successRate: number;
    averageConfidence: number;
    averageLatency: number;
    averageQuality: number;
  };
  
  recommendations?: {
    suggestedConfig?: any;
    suggestedAgentConfigs?: any;
    warnings?: string[];
  };
  
  createdAt: Date;
  updatedAt: Date;
  lastSeen: Date;
}

/**
 * Extract patterns from execution history
 */
export async function extractPatterns(
  orchestratorId?: string,
  dateRange?: { start: Date; end: Date }
): Promise<ExecutionPattern[]> {
  try {
    logger.info(`[PatternExtractor] Extracting patterns${orchestratorId ? ` for orchestrator: ${orchestratorId}` : ' from all orchestrators'}`);
    
    // Get executions in date range
    const filter: any = {};
    if (orchestratorId) {
      filter.orchestratorId = orchestratorId;
    }
    if (dateRange) {
      filter.startedAt = {
        $gte: dateRange.start,
        $lte: dateRange.end,
      };
    }
    
    const executions = await OrchestratorExecution.find(filter)
      .sort({ startedAt: -1 })
      .limit(1000); // Limit for performance
    
    if (executions.length < 10) {
      logger.warn('[PatternExtractor] Not enough executions to extract patterns');
      return [];
    }
    
    // Cluster similar queries
    const clusters = await clusterSimilarQueries(executions);
    
    // Extract patterns from clusters
    const patterns: ExecutionPattern[] = [];
    
    for (const cluster of clusters) {
      const pattern = await analyzeCluster(cluster, orchestratorId || undefined);
      if (pattern) {
        patterns.push(pattern);
      }
    }
    
    logger.info(`[PatternExtractor] Extracted ${patterns.length} patterns`);
    return patterns;
  } catch (error: any) {
    logger.error('[PatternExtractor] Error extracting patterns:', error);
    throw error;
  }
}

/**
 * Cluster similar queries using embeddings
 */
async function clusterSimilarQueries(executions: any[]): Promise<any[]> {
  const clusters: any[] = [];
  const processed = new Set<string>();
  
  for (const execution of executions) {
    if (processed.has(execution._id.toString())) continue;
    
    const cluster = {
      executions: [execution],
      queryEmbedding: await generateEmbedding(execution.userQuery),
    };
    
    // Find similar queries
    for (const other of executions) {
      if (processed.has(other._id.toString())) continue;
      if (execution._id.toString() === other._id.toString()) continue;
      
      const otherEmbedding = await generateEmbedding(other.userQuery);
      const similarity = cosineSimilarity(cluster.queryEmbedding, otherEmbedding);
      
      if (similarity > 0.8) { // Similarity threshold
        cluster.executions.push(other);
        processed.add(other._id.toString());
      }
    }
    
    if (cluster.executions.length >= 3) { // Minimum cluster size
      clusters.push(cluster);
      processed.add(execution._id.toString());
    }
  }
  
  return clusters;
}

/**
 * Analyze a cluster to extract patterns
 */
async function analyzeCluster(cluster: any, orchestratorId?: string): Promise<ExecutionPattern | null> {
  const executions = cluster.executions;
  
  // Get performance metrics for these executions
  const executionIds = executions.map((e: any) => e._id);
  const metricsFilter: any = {
    executionId: { $in: executionIds },
  };
  if (orchestratorId) {
    metricsFilter.orchestratorId = orchestratorId;
  }
  const metrics = await PerformanceMetrics.find(metricsFilter);
  
  // Calculate statistics
  const successCount = executions.filter((e: any) => e.status === 'completed').length;
  const successRate = (successCount / executions.length) * 100;
  
  const avgConfidence = metrics.length > 0
    ? metrics.reduce((sum, m) => sum + (m.confidence.overall || 0), 0) / metrics.length
    : 0;
  
  const avgLatency = metrics.length > 0
    ? metrics.reduce((sum, m) => sum + m.execution.latency.total, 0) / metrics.length
    : 0;
  
  const avgQuality = metrics.length > 0
    ? metrics.reduce((sum, m) => sum + (m.quality.outputCompleteness || 0), 0) / metrics.length
    : 0;
  
  // Determine pattern type
  const patternType = successRate > 80 ? 'success' : successRate < 30 ? 'failure' : 'optimization';
  
  // Extract query pattern (common words/phrases)
  const queryPattern = extractQueryPattern(executions.map((e: any) => e.userQuery));
  
  // Extract common configs
  const commonConfigs = extractCommonConfigs(executions);
  
  // Generate recommendations
  const recommendations = generateRecommendations(
    patternType,
    successRate,
    avgConfidence,
    avgQuality,
    commonConfigs
  );
  
  return {
    name: `${patternType}-pattern-${Date.now()}`,
    description: `Pattern for queries similar to: ${executions[0].userQuery.substring(0, 50)}...`,
    patternType,
    characteristics: {
      queryPattern,
      queryCategory: executions[0].classification?.category,
      orchestratorConfig: commonConfigs.orchestratorConfig,
      agentConfigs: commonConfigs.agentConfigs,
      typicalLatency: avgLatency,
      typicalConfidence: avgConfidence,
    },
    examples: {
      queries: executions.map((e: any) => e.userQuery).slice(0, 10),
      executionIds: executions.map((e: any) => e._id.toString()).slice(0, 10),
    },
    statistics: {
      occurrenceCount: executions.length,
      successRate,
      averageConfidence: avgConfidence,
      averageLatency: avgLatency,
      averageQuality: avgQuality,
    },
    recommendations,
    createdAt: new Date(),
    updatedAt: new Date(),
    lastSeen: new Date(),
  };
}

/**
 * Extract common query pattern from similar queries
 */
function extractQueryPattern(queries: string[]): string {
  // Simple pattern extraction (can be enhanced with NLP)
  const words = queries.join(' ').toLowerCase().split(/\s+/);
  const wordFreq: Record<string, number> = {};
  
  for (const word of words) {
    if (word.length > 3) { // Ignore short words
      wordFreq[word] = (wordFreq[word] || 0) + 1;
    }
  }
  
  const commonWords = Object.entries(wordFreq)
    .filter(([_, count]) => count >= queries.length * 0.5) // Appears in at least 50% of queries
    .map(([word]) => word)
    .slice(0, 5);
  
  return commonWords.join(' ');
}

/**
 * Extract common configs from executions
 */
function extractCommonConfigs(executions: any[]): any {
  // TODO: Extract from orchestrator configs
  return {
    orchestratorConfig: {},
    agentConfigs: {},
  };
}

/**
 * Generate recommendations based on pattern analysis
 */
function generateRecommendations(
  patternType: string,
  successRate: number,
  avgConfidence: number,
  avgQuality: number,
  commonConfigs: any
): ExecutionPattern['recommendations'] {
  const recommendations: ExecutionPattern['recommendations'] = {};
  
  if (patternType === 'success') {
    recommendations.suggestedConfig = commonConfigs.orchestratorConfig;
    recommendations.suggestedAgentConfigs = commonConfigs.agentConfigs;
  } else if (patternType === 'failure') {
    recommendations.warnings = [
      `This query pattern has a ${successRate.toFixed(1)}% success rate`,
      `Consider using different agent configs or approach`,
    ];
  } else {
    recommendations.suggestedConfig = commonConfigs.orchestratorConfig;
    recommendations.warnings = [
      `Success rate is ${successRate.toFixed(1)}%, consider optimization`,
    ];
  }
  
  return recommendations;
}

/**
 * Cosine similarity between two vectors
 */
function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length !== b.length) return 0;
  
  let dotProduct = 0;
  let normA = 0;
  let normB = 0;
  
  for (let i = 0; i < a.length; i++) {
    dotProduct += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  
  return dotProduct / (Math.sqrt(normA) * Math.sqrt(normB));
}

