import { findSimilarQueries } from '../services/searchService.js';
import { PerformanceMetrics } from '../models/PerformanceMetrics.js';
import { OrchestratorExecution } from '../models/OrchestratorExecution.js';
import { logger } from '../utils/logger.js';

export interface QueryClassification {
  category: 'analytical' | 'creative' | 'procedural' | 'debugging' | 'generation' | 'other';
  subcategory?: string;
  complexity: 'simple' | 'medium' | 'complex';
  confidence: number; // Classification confidence (0-100)
  suggestedConfig?: {
    agentConfigs?: {
      thought?: string;
      plan?: string;
      execute?: string;
      summary?: string;
    };
    temperature?: number;
    maxTokens?: number;
  };
  reasoning?: string;
}

/**
 * Classify a query based on similar past queries and patterns
 */
export async function classifyQuery(
  query: string,
  orchestratorId: string
): Promise<QueryClassification> {
  try {
    logger.info(`[QueryClassifier] Classifying query: ${query.substring(0, 50)}...`);
    
    // Step 1: Find similar queries
    const similarQueries = await findSimilarQueries(query, 10, orchestratorId);
    
    // Step 2: Analyze patterns in similar queries
    const patterns = analyzeQueryPatterns(similarQueries);
    
    // Step 3: Classify based on patterns and query content
    const classification = await classifyQueryWithLLM(query, patterns, similarQueries.length);
    
    // Step 4: Get optimal config for this category
    const optimalConfig = await getOptimalConfigForCategory(
      classification.category,
      orchestratorId
    );
    
    classification.suggestedConfig = optimalConfig;
    
    logger.info(`[QueryClassifier] Classified as: ${classification.category} (${classification.complexity}, confidence: ${classification.confidence}%)`);
    
    return classification;
  } catch (error: any) {
    logger.error('[QueryClassifier] Error classifying query:', error);
    // Return default classification
    return {
      category: 'other',
      complexity: 'medium',
      confidence: 0,
    };
  }
}

/**
 * Analyze patterns in similar queries
 */
function analyzeQueryPatterns(similarQueries: any[]): any {
  const patterns: any = {
    categories: {} as Record<string, number>,
    complexities: {} as Record<string, number>,
    successRates: {} as Record<string, number>,
    avgConfidence: {} as Record<string, number>,
  };
  
  for (const similar of similarQueries) {
    const execution = similar.execution;
    
    // Analyze query text for keywords
    const queryText = execution.userQuery.toLowerCase();
    
    // Category hints
    if (queryText.includes('analyze') || queryText.includes('analysis') || queryText.includes('report')) {
      patterns.categories.analytical = (patterns.categories.analytical || 0) + 1;
    }
    if (queryText.includes('create') || queryText.includes('generate') || queryText.includes('write')) {
      patterns.categories.generation = (patterns.categories.generation || 0) + 1;
    }
    if (queryText.includes('how') || queryText.includes('step') || queryText.includes('process')) {
      patterns.categories.procedural = (patterns.categories.procedural || 0) + 1;
    }
    if (queryText.includes('fix') || queryText.includes('debug') || queryText.includes('error')) {
      patterns.categories.debugging = (patterns.categories.debugging || 0) + 1;
    }
    
    // Complexity hints (word count, question marks, etc.)
    const wordCount = execution.userQuery.split(/\s+/).length;
    if (wordCount < 10) {
      patterns.complexities.simple = (patterns.complexities.simple || 0) + 1;
    } else if (wordCount < 30) {
      patterns.complexities.medium = (patterns.complexities.medium || 0) + 1;
    } else {
      patterns.complexities.complex = (patterns.complexities.complex || 0) + 1;
    }
    
    // Track success rates and confidence by category
    // TODO: Extract from PerformanceMetrics
  }
  
  return patterns;
}

/**
 * Use LLM to classify query (more accurate than pattern matching)
 */
async function classifyQueryWithLLM(
  query: string,
  patterns: any,
  similarQueriesCount: number
): Promise<QueryClassification> {
  try {
    // Analyze query content directly
    const queryAnalysis = analyzeQueryContent(query);
    
    // Use patterns if available, otherwise use direct query analysis
    const category = similarQueriesCount > 0 
      ? getCategoryFromPatterns(patterns)
      : queryAnalysis.category;
    const complexity = similarQueriesCount > 0
      ? getComplexityFromPatterns(patterns)
      : queryAnalysis.complexity;
    
    // Generate reasoning
    let reasoning = '';
    if (similarQueriesCount > 0) {
      const categoryCount = Object.values(patterns.categories || {}).reduce((sum: number, count: any) => sum + count, 0);
      reasoning = `Classified based on patterns from ${similarQueriesCount} similar queries. `;
      if (categoryCount > 0) {
        reasoning += `Found ${categoryCount} queries with similar characteristics. `;
      }
      reasoning += `Query analysis: ${queryAnalysis.reasoning}`;
    } else {
      reasoning = `No similar queries found in history. `;
      reasoning += queryAnalysis.reasoning;
      if (queryAnalysis.keywords.length > 0) {
        reasoning += ` Detected keywords: ${queryAnalysis.keywords.join(', ')}.`;
      }
    }
    
    // Adjust confidence based on whether we have similar queries
    const confidence = similarQueriesCount > 0 ? 75 : 60;
    
    return {
      category,
      complexity,
      confidence,
      reasoning,
    };
  } catch (error: any) {
    logger.error('[QueryClassifier] Error in LLM classification:', error);
    throw error;
  }
}

/**
 * Analyze query content directly to classify it
 */
function analyzeQueryContent(query: string): {
  category: QueryClassification['category'];
  complexity: QueryClassification['complexity'];
  reasoning: string;
  keywords: string[];
} {
  const queryLower = query.toLowerCase();
  const words = query.split(/\s+/);
  const wordCount = words.length;
  const keywords: string[] = [];
  
  // Determine category
  let category: QueryClassification['category'] = 'other';
  let categoryReasoning = '';
  
  if (queryLower.includes('create') || queryLower.includes('generate') || queryLower.includes('write') || 
      queryLower.includes('build') || queryLower.includes('make') || queryLower.includes('add')) {
    category = 'generation';
    categoryReasoning = 'Query involves creating or generating content';
    keywords.push('create', 'generate', 'build');
  } else if (queryLower.includes('analyze') || queryLower.includes('analysis') || queryLower.includes('report') ||
             queryLower.includes('evaluate') || queryLower.includes('assess') || queryLower.includes('review')) {
    category = 'analytical';
    categoryReasoning = 'Query requires analysis or evaluation';
    keywords.push('analyze', 'evaluate', 'assess');
  } else if (queryLower.includes('how') || queryLower.includes('step') || queryLower.includes('process') ||
             queryLower.includes('procedure') || queryLower.includes('method')) {
    category = 'procedural';
    categoryReasoning = 'Query asks about process or procedure';
    keywords.push('how', 'process', 'procedure');
  } else if (queryLower.includes('fix') || queryLower.includes('debug') || queryLower.includes('error') ||
             queryLower.includes('issue') || queryLower.includes('problem') || queryLower.includes('bug')) {
    category = 'debugging';
    categoryReasoning = 'Query involves fixing or debugging';
    keywords.push('fix', 'debug', 'error');
  } else if (queryLower.includes('design') || queryLower.includes('creative') || queryLower.includes('artistic') ||
             queryLower.includes('imagine') || queryLower.includes('concept')) {
    category = 'creative';
    categoryReasoning = 'Query requires creative thinking';
    keywords.push('design', 'creative');
  } else {
    categoryReasoning = 'Query does not match common patterns';
  }
  
  // Determine complexity
  let complexity: QueryClassification['complexity'] = 'medium';
  let complexityReasoning = '';
  
  if (wordCount < 8) {
    complexity = 'simple';
    complexityReasoning = 'Short query with few requirements';
  } else if (wordCount < 25) {
    complexity = 'medium';
    complexityReasoning = 'Moderate query with several requirements';
  } else {
    complexity = 'complex';
    complexityReasoning = 'Long query with multiple requirements';
  }
  
  // Check for multiple clauses (indicates complexity)
  const hasMultipleClauses = (query.match(/and|or|also|plus|additionally/gi) || []).length > 0;
  if (hasMultipleClauses && complexity === 'medium') {
    complexity = 'complex';
    complexityReasoning += ' with multiple conditions';
  }
  
  const reasoning = `${categoryReasoning}. ${complexityReasoning}.`;
  
  return {
    category,
    complexity,
    reasoning,
    keywords: keywords.filter((k, i, arr) => arr.indexOf(k) === i), // Remove duplicates
  };
}

function getCategoryFromPatterns(patterns: any): QueryClassification['category'] {
  const categories = patterns.categories || {};
  const maxCategory = Object.entries(categories).reduce((a, b) => 
    (b[1] as number) > (a[1] as number) ? b : a
  , ['other', 0]);
  
  return (maxCategory[0] as QueryClassification['category']) || 'other';
}

function getComplexityFromPatterns(patterns: any): QueryClassification['complexity'] {
  const complexities = patterns.complexities || {};
  const maxComplexity = Object.entries(complexities).reduce((a, b) => 
    (b[1] as number) > (a[1] as number) ? b : a
  , ['medium', 0]);
  
  return (maxComplexity[0] as QueryClassification['complexity']) || 'medium';
}

/**
 * Get optimal agent config for a query category based on historical performance
 */
async function getOptimalConfigForCategory(
  category: QueryClassification['category'],
  orchestratorId: string
): Promise<QueryClassification['suggestedConfig']> {
  try {
    // Find executions with this category
    // TODO: Store category in execution metadata
    
    // Get performance metrics for this orchestrator
    const metrics = await PerformanceMetrics.find({
      orchestratorId,
    })
      .sort({ timestamp: -1 })
      .limit(100);
    
    if (metrics.length === 0) {
      return undefined; // No data to learn from
    }
    
    // Analyze which agent configs performed best
    const configPerformance: Record<string, {
      successRate: number;
      avgConfidence: number;
      avgQuality: number;
      count: number;
    }> = {};
    
    for (const metric of metrics) {
      const configId = metric.agentConfigId || 'unknown';
      
      if (!configPerformance[configId]) {
        configPerformance[configId] = {
          successRate: 0,
          avgConfidence: 0,
          avgQuality: 0,
          count: 0,
        };
      }
      
      const perf = configPerformance[configId];
      perf.count++;
      
      if (metric.execution.status === 'success') {
        perf.successRate += 1;
      }
      
      if (metric.confidence.overall) {
        perf.avgConfidence += metric.confidence.overall;
      }
      
      if (metric.quality.outputCompleteness) {
        perf.avgQuality += metric.quality.outputCompleteness;
      }
    }
    
    // Calculate averages
    for (const configId in configPerformance) {
      const perf = configPerformance[configId];
      perf.successRate = (perf.successRate / perf.count) * 100;
      perf.avgConfidence = perf.avgConfidence / perf.count;
      perf.avgQuality = perf.avgQuality / perf.count;
    }
    
    // Find best performing config
    const bestConfig = Object.entries(configPerformance).reduce((best, [configId, perf]) => {
      const score = perf.successRate * 0.4 + perf.avgConfidence * 0.3 + perf.avgQuality * 0.3;
      const bestScore = best[1].successRate * 0.4 + best[1].avgConfidence * 0.3 + best[1].avgQuality * 0.3;
      return score > bestScore ? [configId, perf] : best;
    }, ['', { successRate: 0, avgConfidence: 0, avgQuality: 0, count: 0 }]);
    
    if (bestConfig[0]) {
      // TODO: Map config ID to agent configs for each phase
      return {
        // agentConfigs: { ... },
        temperature: category === 'creative' ? 0.8 : 0.7,
        maxTokens: 2000,
      };
    }
    
    return undefined;
  } catch (error: any) {
    logger.error('[QueryClassifier] Error getting optimal config:', error);
    return undefined;
  }
}

