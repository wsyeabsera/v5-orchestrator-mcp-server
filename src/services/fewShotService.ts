import { findSimilarSuccessfulExecutions, SimilarExecution } from '../services/searchService.js';
import { PerformanceMetrics } from '../models/PerformanceMetrics.js';
import { logger } from '../utils/logger.js';

export interface FewShotExample {
  executionId: string;
  query: string;
  thought?: any;
  plan?: any;
  execution?: any;
  summary?: string;
  confidence?: number;
  quality?: number;
  similarity: number;
}

export interface FewShotContext {
  examples: FewShotExample[];
  count: number;
  averageSimilarity: number;
  averageConfidence: number;
}

/**
 * Extract few-shot examples from similar successful executions
 */
export async function extractFewShotExamples(
  query: string,
  phase: 'thought' | 'plan' | 'execution' | 'summary',
  limit: number = 3,
  orchestratorId?: string,
  options?: {
    useFallback?: boolean;
    minSimilarity?: number; // Lower threshold for first executions
  }
): Promise<FewShotContext> {
  try {
    logger.info(`[FewShotService] Extracting examples for phase: ${phase}, query: ${query.substring(0, 50)}...`);
    
    // Find similar successful executions with fallback support
    const similarExecutions = await findSimilarSuccessfulExecutions(
      query,
      limit * 2, // Get more to filter
      orchestratorId,
      {
        useFallback: options?.useFallback !== false, // Default true
        minSimilarity: options?.minSimilarity || 0.3, // Lower threshold for first executions
      }
    );
    
    // Extract examples based on phase
    const examples: FewShotExample[] = [];
    
    for (const similar of similarExecutions) {
      const execution = similar.execution;
      
      // Skip if missing required phase data
      if (phase === 'thought' && !execution.results?.thought) continue;
      if (phase === 'plan' && !execution.results?.plan) continue;
      if (phase === 'execution' && !execution.results?.execution) continue;
      if (phase === 'summary' && !execution.results?.summary) continue;
      
      // Extract confidence and quality from PerformanceMetrics
      let confidence: number | undefined;
      let quality: number | undefined;
      
      const metrics = await PerformanceMetrics.findOne({
        executionId: execution._id,
      });
      
      if (metrics) {
        confidence = metrics.confidence?.overall;
        quality = metrics.quality?.outputCompleteness;
      }
      
      examples.push({
        executionId: similar.executionId,
        query: execution.userQuery,
        thought: execution.results?.thought,
        plan: execution.results?.plan,
        execution: execution.results?.execution,
        summary: execution.results?.summary,
        confidence,
        quality,
        similarity: similar.similarity,
      });
      
      // Stop when we have enough examples
      if (examples.length >= limit) {
        break;
      }
    }
    
    // Calculate averages
    const averageSimilarity = examples.length > 0
      ? examples.reduce((sum, e) => sum + e.similarity, 0) / examples.length
      : 0;
    
    const averageConfidence = examples.length > 0
      ? examples.filter(e => e.confidence).reduce((sum, e) => sum + (e.confidence || 0), 0) / examples.filter(e => e.confidence).length
      : 0;
    
    logger.info(`[FewShotService] Extracted ${examples.length} examples with avg similarity: ${averageSimilarity.toFixed(2)}`);
    
    return {
      examples,
      count: examples.length,
      averageSimilarity,
      averageConfidence,
    };
  } catch (error: any) {
    logger.error('[FewShotService] Error extracting few-shot examples:', error);
    throw error;
  }
}

/**
 * Format examples for prompt injection
 */
export function formatFewShotExamples(
  examples: FewShotExample[],
  phase: 'thought' | 'plan' | 'execution' | 'summary'
): string {
  if (examples.length === 0) {
    return '';
  }
  
  let formatted = `\n\n## Examples of Successful ${phase.charAt(0).toUpperCase() + phase.slice(1)}s\n\n`;
  
  examples.forEach((example, index) => {
    formatted += `### Example ${index + 1} (Similarity: ${(example.similarity * 100).toFixed(1)}%)\n\n`;
    formatted += `**User Query:** ${example.query}\n\n`;
    
    if (phase === 'thought' && example.thought) {
      const thoughtText = typeof example.thought === 'string'
        ? example.thought
        : JSON.stringify(example.thought, null, 2);
      formatted += `**Thought:**\n${thoughtText}\n\n`;
    }
    
    if (phase === 'plan' && example.plan) {
      const planText = typeof example.plan === 'string'
        ? example.plan
        : JSON.stringify(example.plan, null, 2);
      formatted += `**Plan:**\n${planText}\n\n`;
    }
    
    if (phase === 'execution' && example.execution) {
      const execText = typeof example.execution === 'string'
        ? example.execution
        : JSON.stringify(example.execution, null, 2);
      formatted += `**Execution:**\n${execText}\n\n`;
    }
    
    if (phase === 'summary' && example.summary) {
      formatted += `**Summary:**\n${example.summary}\n\n`;
    }
    
    if (example.confidence) {
      formatted += `**Confidence:** ${example.confidence}%\n\n`;
    }
    
    formatted += `---\n\n`;
  });
  
  return formatted;
}

/**
 * Format examples in JSON format (for structured prompts)
 */
export function formatFewShotExamplesJSON(
  examples: FewShotExample[],
  phase: 'thought' | 'plan' | 'execution' | 'summary'
): string {
  if (examples.length === 0) {
    return '';
  }
  
  const formattedExamples = examples.map((example, index) => {
    const formatted: any = {
      example: index + 1,
      query: example.query,
      similarity: example.similarity,
    };
    
    if (phase === 'thought' && example.thought) {
      formatted.thought = example.thought;
    }
    if (phase === 'plan' && example.plan) {
      formatted.plan = example.plan;
    }
    if (phase === 'execution' && example.execution) {
      formatted.execution = example.execution;
    }
    if (phase === 'summary' && example.summary) {
      formatted.summary = example.summary;
    }
    if (example.confidence) {
      formatted.confidence = example.confidence;
    }
    
    return formatted;
  });
  
  return JSON.stringify(formattedExamples, null, 2);
}

/**
 * Get few-shot examples with smart selection
 */
export async function getSmartFewShotExamples(
  query: string,
  phase: 'thought' | 'plan' | 'execution' | 'summary',
  orchestratorId?: string,
  options?: {
    minSimilarity?: number; // Minimum similarity threshold (default: 0.3 for first executions, 0.7 otherwise)
    maxExamples?: number; // Maximum examples (default: 3)
    requireHighQuality?: boolean; // Only include high-quality examples (default: false)
    useFallback?: boolean; // Use MongoDB fallback (default: true)
  }
): Promise<FewShotContext> {
  const minSimilarity = options?.minSimilarity || 0.3; // Lower default for first executions
  const maxExamples = options?.maxExamples || 3;
  const requireHighQuality = options?.requireHighQuality || false;
  
  // Get examples with fallback support
  const context = await extractFewShotExamples(
    query,
    phase,
    maxExamples * 2, // Get more to filter
    orchestratorId,
    {
      useFallback: options?.useFallback !== false,
      minSimilarity: minSimilarity * 0.7, // Even lower for extraction, filter later
    }
  );
  
  // Filter by similarity
  const filtered = context.examples.filter(e => e.similarity >= minSimilarity);
  
  // Filter by quality if required
  const qualityFiltered = requireHighQuality
    ? filtered.filter(e => e.quality && e.quality >= 80)
    : filtered;
  
  // Sort by similarity (descending) and take top N
  const sorted = qualityFiltered.sort((a, b) => b.similarity - a.similarity);
  const selected = sorted.slice(0, maxExamples);
  
  return {
    examples: selected,
    count: selected.length,
    averageSimilarity: selected.length > 0
      ? selected.reduce((sum, e) => sum + e.similarity, 0) / selected.length
      : 0,
    averageConfidence: selected.length > 0
      ? selected.filter(e => e.confidence).reduce((sum, e) => sum + (e.confidence || 0), 0) / selected.filter(e => e.confidence).length
      : 0,
  };
}

