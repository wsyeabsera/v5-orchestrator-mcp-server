import { getSmartFewShotExamples, formatFewShotExamples } from './fewShotService.js';
import { findSimilarSuccessfulExecutions } from '../services/searchService.js';
import { retrieveMemories } from './memoryService.js';
import { callMcpTool } from '../utils/mcpClient.js';
import { config } from '../config.js';
import { logger } from '../utils/logger.js';
import { Orchestrator, AgentConfig, OrchestratorExecution, PerformanceMetrics } from '../models/index.js';

export interface PromptEnhancementOptions {
  includeFewShot?: boolean; // Include few-shot examples (default: true)
  includeContext?: boolean; // Include similar execution context (default: true)
  includePatterns?: boolean; // Include learned patterns (default: false)
  maxFewShotExamples?: number; // Max few-shot examples (default: 3)
  minSimilarity?: number; // Minimum similarity for examples (default: 0.7)
  useMetaPrompting?: boolean; // Use LLM to enhance prompt (default: true)
}

/**
 * Enhance a system prompt with context and examples
 */
export async function enhancePrompt(
  basePrompt: string,
  userQuery: string,
  orchestratorId: string,
  phase: 'thought' | 'plan' | 'execution' | 'summary',
  options: PromptEnhancementOptions = {}
): Promise<string> {
  try {
    logger.info(`[PromptEnhancer] Enhancing prompt for phase: ${phase}`);
    logger.info(`[PromptEnhancer] Base prompt length: ${basePrompt.length} characters`);
    logger.info(`[PromptEnhancer] User query: "${userQuery.substring(0, 100)}${userQuery.length > 100 ? '...' : ''}"`);
    logger.info(`[PromptEnhancer] Orchestrator ID: ${orchestratorId}`);
    
    const {
      includeFewShot = true,
      includeContext = true,
      includePatterns = false,
      maxFewShotExamples = 3,
      minSimilarity = 0.7,
      useMetaPrompting = true,
    } = options;
    
    logger.debug(`[PromptEnhancer] Options: includeFewShot=${includeFewShot}, includeContext=${includeContext}, useMetaPrompting=${useMetaPrompting}, minSimilarity=${minSimilarity}`);
    
    let enhancedPrompt = basePrompt;
    const initialLength = basePrompt.length;
    
    // Step 1: Add few-shot examples
    if (includeFewShot) {
      logger.debug(`[PromptEnhancer] Step 1: Retrieving few-shot examples (minSimilarity: ${minSimilarity}, maxExamples: ${maxFewShotExamples})`);
      let fewShotContext = await getSmartFewShotExamples(
        userQuery,
        phase,
        orchestratorId,
        {
          minSimilarity,
          maxExamples: maxFewShotExamples,
          requireHighQuality: true,
        }
      );
      
      logger.info(`[PromptEnhancer] Few-shot examples found (initial): ${fewShotContext.examples.length} (avg similarity: ${(fewShotContext.averageSimilarity * 100).toFixed(1)}%, avg confidence: ${(fewShotContext.averageConfidence * 100).toFixed(1)}%)`);
      
      // Fallback: If no examples found with high quality requirement, try without it
      if (fewShotContext.examples.length === 0) {
        logger.debug(`[PromptEnhancer] No high-quality examples found, trying without quality requirement`);
        fewShotContext = await getSmartFewShotExamples(
          userQuery,
          phase,
          orchestratorId,
          {
            minSimilarity,
            maxExamples: maxFewShotExamples,
            requireHighQuality: false,
          }
        );
        logger.info(`[PromptEnhancer] Few-shot examples found (fallback): ${fewShotContext.examples.length}`);
      }
      
      // Fallback: If still no examples, try with lower similarity threshold
      if (fewShotContext.examples.length === 0 && minSimilarity > 0.5) {
        const lowerThreshold = Math.max(0.5, minSimilarity - 0.2);
        logger.debug(`[PromptEnhancer] No examples found with threshold ${minSimilarity}, trying lower threshold: ${lowerThreshold}`);
        fewShotContext = await getSmartFewShotExamples(
          userQuery,
          phase,
          orchestratorId,
          {
            minSimilarity: lowerThreshold,
            maxExamples: maxFewShotExamples,
            requireHighQuality: false,
          }
        );
        logger.info(`[PromptEnhancer] Few-shot examples found (lower threshold): ${fewShotContext.examples.length}`);
      }
      
      if (fewShotContext.examples.length > 0) {
        const examplesText = formatFewShotExamples(fewShotContext.examples, phase);
        const beforeLength = enhancedPrompt.length;
        enhancedPrompt += examplesText;
        const afterLength = enhancedPrompt.length;
        
        logger.info(`[PromptEnhancer] Added ${fewShotContext.examples.length} few-shot examples (prompt length: ${beforeLength} → ${afterLength}, +${afterLength - beforeLength} chars)`);
        logger.debug(`[PromptEnhancer] Few-shot example queries: ${fewShotContext.examples.map((e, i) => `${i + 1}. "${e.query.substring(0, 50)}..." (similarity: ${(e.similarity * 100).toFixed(1)}%, quality: ${e.quality ? e.quality.toFixed(1) : 'N/A'})`).join(', ')}`);
      } else {
        logger.warn(`[PromptEnhancer] No few-shot examples found after all fallback attempts`);
      }
    } else {
      logger.debug(`[PromptEnhancer] Step 1: Skipping few-shot examples (includeFewShot=false)`);
    }
    
    // Step 2: Add context from similar executions
    if (includeContext) {
      logger.debug(`[PromptEnhancer] Step 2: Retrieving context from similar executions`);
      let similarExecutions = await findSimilarSuccessfulExecutions(
        userQuery,
        3,
        orchestratorId
      );
      
      logger.info(`[PromptEnhancer] Similar executions found (initial): ${similarExecutions.length}`);
      if (similarExecutions.length > 0) {
        logger.debug(`[PromptEnhancer] Similarity scores: ${similarExecutions.map((e, i) => `${i + 1}. ${(e.similarity * 100).toFixed(1)}%`).join(', ')}`);
      }
      
      // Fallback: If no similar executions found, try with broader search (no quality/confidence filters)
      if (similarExecutions.length === 0) {
        logger.debug(`[PromptEnhancer] No similar executions found with quality filters, trying broader search`);
        const { findSimilarExecutions } = await import('../services/searchService.js');
        similarExecutions = await findSimilarExecutions(userQuery, 3, {
          status: 'completed',
          orchestratorId,
          type: 'combined',
        });
        logger.info(`[PromptEnhancer] Similar executions found (fallback): ${similarExecutions.length}`);
      }
      
      if (similarExecutions.length > 0) {
        const beforeLength = enhancedPrompt.length;
        const contextText = `\n\n## Context from Similar Executions\n\n`;
        const contextDetails = similarExecutions.map((exec, index) => {
          return `**Similar Query ${index + 1}:** ${exec.execution.userQuery}\n` +
                 `- Status: ${exec.execution.status}\n` +
                 `- Similarity: ${(exec.similarity * 100).toFixed(1)}%\n` +
                 (exec.execution.results?.summary ? `- Summary: ${exec.execution.results.summary.substring(0, 200)}...\n` : '');
        }).join('\n');
        
        enhancedPrompt += contextText + contextDetails;
        const afterLength = enhancedPrompt.length;
        
        logger.info(`[PromptEnhancer] Added context from ${similarExecutions.length} similar executions (prompt length: ${beforeLength} → ${afterLength}, +${afterLength - beforeLength} chars)`);
        logger.debug(`[PromptEnhancer] Similar execution queries: ${similarExecutions.map((e, i) => `${i + 1}. "${e.execution.userQuery.substring(0, 50)}..." (similarity: ${(e.similarity * 100).toFixed(1)}%)`).join(', ')}`);
      } else {
        logger.warn(`[PromptEnhancer] No similar executions found for context after fallback attempts`);
      }
    } else {
      logger.debug(`[PromptEnhancer] Step 2: Skipping context addition (includeContext=false)`);
    }
    
    // Step 3: Add learned patterns (if available)
    if (includePatterns) {
      logger.debug(`[PromptEnhancer] Step 3: Retrieving learned patterns`);
      try {
        const { ExecutionPattern } = await import('../models/ExecutionPattern.js');
        const { generateEmbedding } = await import('../utils/embeddings.js');
        const { searchSimilarExecutions } = await import('../utils/pinecone.js');
        
        // Generate embedding for query to find relevant patterns
        const queryEmbedding = await generateEmbedding(userQuery);
        
        // Search for similar executions to find patterns
        const similarExecutions = await searchSimilarExecutions(
          queryEmbedding,
          10,
          {
            orchestratorId,
            status: 'completed',
            type: 'combined',
          }
        );
        
        if (similarExecutions.length > 0) {
          // Get patterns that match these executions
          // Convert executionIds to ObjectIds if needed
          const mongoose = await import('mongoose');
          const executionIds = similarExecutions
            .map(e => e.executionId)
            .filter(id => mongoose.Types.ObjectId.isValid(id))
            .map(id => new mongoose.Types.ObjectId(id));
          
          const patterns = executionIds.length > 0
            ? await ExecutionPattern.find({
                'examples.executionIds': { $in: executionIds },
                patternType: 'success',
                ...(orchestratorId ? { orchestratorId: new mongoose.Types.ObjectId(orchestratorId) } : {}),
              }).limit(3)
            : [];
          
          if (patterns.length > 0) {
            const beforeLength = enhancedPrompt.length;
            const patternText = `\n\n## Learned Patterns from Similar Successful Executions\n\n`;
            const patternDetails = patterns.map((pattern, index) => {
              const warnings = pattern.recommendations?.warnings;
              return `**Pattern ${index + 1}: ${pattern.name}**\n` +
                     `- Type: ${pattern.patternType}\n` +
                     `- Success Rate: ${(pattern.statistics.successRate * 100).toFixed(1)}%\n` +
                     `- Average Confidence: ${(pattern.statistics.averageConfidence * 100).toFixed(1)}%\n` +
                     (warnings && warnings.length > 0 
                       ? `- Warnings: ${warnings.join(', ')}\n`
                       : '');
            }).join('\n');
            
            enhancedPrompt += patternText + patternDetails;
            const afterLength = enhancedPrompt.length;
            
            logger.info(`[PromptEnhancer] Added ${patterns.length} learned patterns (prompt length: ${beforeLength} → ${afterLength}, +${afterLength - beforeLength} chars)`);
          } else {
            logger.debug(`[PromptEnhancer] No patterns found for similar executions`);
          }
        }
      } catch (error: any) {
        logger.error('[PromptEnhancer] Failed to retrieve patterns:', {
          error: error.message,
          stack: error.stack,
          errorName: error.name,
          orchestratorId,
          phase,
        });
        // Continue without patterns
      }
    }
    
    // Step 3.5: Add memories from memory bank
    logger.debug(`[PromptEnhancer] Step 3: Retrieving memories from memory bank`);
    try {
      const memories = await retrieveMemories(
        userQuery,
        orchestratorId,
        3,
        {
          category: 'success',
          minEffectiveness: 70,
        }
      );
      
      logger.info(`[PromptEnhancer] Memories found: ${memories.length}`);
      
      if (memories.length > 0) {
        const beforeLength = enhancedPrompt.length;
        const memoryText = `\n\n## Memory Bank Insights\n\n`;
        const memoryDetails = memories.map((m, index) => {
          return `**${m.memory.title}** (Effectiveness: ${m.memory.performance.effectiveness.toFixed(1)}%)\n` +
                 `- ${m.memory.description}\n` +
                 `- Similarity: ${(m.similarity * 100).toFixed(1)}%\n`;
        }).join('\n');
        
        enhancedPrompt += memoryText + memoryDetails;
        const afterLength = enhancedPrompt.length;
        
        logger.info(`[PromptEnhancer] Added ${memories.length} memories (prompt length: ${beforeLength} → ${afterLength}, +${afterLength - beforeLength} chars)`);
        logger.debug(`[PromptEnhancer] Memory titles: ${memories.map((m, i) => `${i + 1}. "${m.memory.title}" (effectiveness: ${m.memory.performance.effectiveness.toFixed(1)}%)`).join(', ')}`);
      } else {
        logger.debug(`[PromptEnhancer] No memories found (minEffectiveness: 70)`);
      }
    } catch (error: any) {
      logger.error('[PromptEnhancer] Failed to retrieve memories:', {
        error: error.message,
        stack: error.stack,
        errorName: error.name,
        orchestratorId,
        phase,
      });
      // Continue without memories
    }
    
    const beforeMetaLength = enhancedPrompt.length;
    const addedBeforeMeta = beforeMetaLength - initialLength;
    logger.info(`[PromptEnhancer] Enhanced prompt length before meta-prompting: ${beforeMetaLength} characters (base: ${initialLength}, added: ${addedBeforeMeta})`);
    
    // Add minimum enhancement if nothing was added yet
    if (addedBeforeMeta === 0) {
      logger.info(`[PromptEnhancer] No enhancement added yet, adding minimum context enhancement`);
      const minEnhancement = `\n\n## Task Context\n\n**Current Query:** ${userQuery}\n**Phase:** ${phase}\n**Instructions:** Focus on this specific task and provide accurate, helpful responses.\n`;
      enhancedPrompt += minEnhancement;
      const afterMinEnhancement = enhancedPrompt.length;
      logger.info(`[PromptEnhancer] Added minimum enhancement (prompt length: ${beforeMetaLength} → ${afterMinEnhancement}, +${afterMinEnhancement - beforeMetaLength} chars)`);
    }
    
    // Step 4: Use meta-prompting to refine the enhanced prompt
    if (useMetaPrompting) {
      const currentLength = enhancedPrompt.length;
      logger.info(`[PromptEnhancer] Step 4: Starting meta-prompting (enhanced prompt length: ${currentLength})`);
      const beforeMetaPrompting = enhancedPrompt;
      enhancedPrompt = await generateEnhancedPromptWithLLM(
        basePrompt,
        enhancedPrompt,
        userQuery,
        phase,
        orchestratorId
      );
      const afterMetaLength = enhancedPrompt.length;
      
      if (afterMetaLength !== currentLength) {
        logger.info(`[PromptEnhancer] Meta-prompting changed prompt length: ${currentLength} → ${afterMetaLength} (${afterMetaLength > currentLength ? '+' : ''}${afterMetaLength - currentLength} chars)`);
      } else {
        logger.warn(`[PromptEnhancer] Meta-prompting did not change prompt length (${currentLength} → ${afterMetaLength})`);
      }
    } else {
      logger.debug(`[PromptEnhancer] Step 4: Skipping meta-prompting (useMetaPrompting=false)`);
    }
    
    const finalLength = enhancedPrompt.length;
    const totalAdded = finalLength - initialLength;
    logger.info(`[PromptEnhancer] Final enhanced prompt length: ${finalLength} characters (base: ${initialLength}, total added: ${totalAdded} chars, ${totalAdded > 0 ? '+' : ''}${((totalAdded / initialLength) * 100).toFixed(1)}%)`);
    return enhancedPrompt;
  } catch (error: any) {
    logger.error('[PromptEnhancer] Error enhancing prompt:', error);
    // Fallback to base prompt if enhancement fails
    return basePrompt;
  }
}

/**
 * Get diverse query examples from execution history
 * Samples different types of queries (list, create, update, analyze, etc.)
 */
async function getDiverseQueryExamples(
  orchestratorId?: string,
  limit: number = 8
): Promise<Array<{ query: string; summary?: string; category?: string }>> {
  try {
    logger.debug(`[PromptEnhancer] Fetching diverse query examples (limit: ${limit})`);
    
    // Build filter for completed executions
    const filter: any = {
      status: 'completed',
    };
    
    if (orchestratorId) {
      const mongoose = await import('mongoose');
      if (mongoose.Types.ObjectId.isValid(orchestratorId)) {
        filter.orchestratorId = new mongoose.Types.ObjectId(orchestratorId);
      }
    }
    
    // Get completed executions with summaries
    const executions = await OrchestratorExecution.find(filter)
      .select('userQuery results.summary classification.category')
      .sort({ startedAt: -1 })
      .limit(limit * 3) // Get more to sample from
      .lean();
    
    if (executions.length === 0) {
      logger.debug('[PromptEnhancer] No completed executions found for diverse examples');
      return [];
    }
    
    // Categorize queries by action type
    const categorized: Record<string, Array<{ query: string; summary?: string; category?: string }>> = {
      list: [],
      create: [],
      update: [],
      analyze: [],
      get: [],
      delete: [],
      other: [],
    };
    
    for (const exec of executions) {
      const query = exec.userQuery?.toLowerCase() || '';
      const summary = exec.results?.summary;
      const category = exec.classification?.category || 'other';
      
      let actionType = 'other';
      if (query.includes('list') || query.includes('show') || query.includes('get all')) {
        actionType = 'list';
      } else if (query.includes('create') || query.includes('add') || query.includes('new')) {
        actionType = 'create';
      } else if (query.includes('update') || query.includes('modify') || query.includes('edit') || query.includes('change')) {
        actionType = 'update';
      } else if (query.includes('analyze') || query.includes('analyze') || query.includes('report') || query.includes('summary')) {
        actionType = 'analyze';
      } else if (query.includes('get') || query.includes('fetch') || query.includes('retrieve')) {
        actionType = 'get';
      } else if (query.includes('delete') || query.includes('remove')) {
        actionType = 'delete';
      }
      
      categorized[actionType].push({
        query: exec.userQuery || '',
        summary: typeof summary === 'string' ? summary.substring(0, 200) : undefined,
        category,
      });
    }
    
    // Sample diverse examples - try to get at least one from each category
    const examples: Array<{ query: string; summary?: string; category?: string }> = [];
    const categories = ['list', 'create', 'update', 'analyze', 'get', 'delete', 'other'];
    
    // First pass: get one from each category
    for (const cat of categories) {
      if (categorized[cat].length > 0 && examples.length < limit) {
        examples.push(categorized[cat][0]);
      }
    }
    
    // Second pass: fill remaining slots with high-quality examples
    const allRemaining = executions
      .filter(exec => !examples.some(ex => ex.query === exec.userQuery))
      .map(exec => ({
        query: exec.userQuery || '',
        summary: typeof exec.results?.summary === 'string' 
          ? exec.results.summary.substring(0, 200) 
          : undefined,
        category: exec.classification?.category || 'other',
      }));
    
    // Shuffle and add until we reach limit
    const shuffled = allRemaining.sort(() => Math.random() - 0.5);
    for (const example of shuffled) {
      if (examples.length >= limit) break;
      examples.push(example);
    }
    
    logger.info(`[PromptEnhancer] Retrieved ${examples.length} diverse query examples`);
    return examples.slice(0, limit);
  } catch (error: any) {
    logger.warn('[PromptEnhancer] Error fetching diverse query examples:', error.message);
    return [];
  }
}

/**
 * Use LLM to generate enhanced prompt (meta-prompting)
 */
async function generateEnhancedPromptWithLLM(
  basePrompt: string,
  enhancedPrompt: string,
  userQuery: string,
  phase: string,
  orchestratorId: string
): Promise<string> {
  try {
    logger.debug(`[PromptEnhancer] Starting meta-prompting for phase: ${phase}`);
    
    // Get diverse query examples from execution history
    const diverseExamples = await getDiverseQueryExamples(orchestratorId, 8);
    logger.debug(`[PromptEnhancer] Retrieved ${diverseExamples.length} diverse query examples for meta-prompting`);
    
    // Build real query examples section
    let queryExamplesSection = '';
    if (diverseExamples.length > 0) {
      queryExamplesSection = `\n\n## Real Query Examples from Execution History\n\n`;
      queryExamplesSection += `Here are diverse examples of queries that have been successfully processed:\n\n`;
      
      diverseExamples.forEach((example, index) => {
        queryExamplesSection += `${index + 1}. **Query:** "${example.query}"\n`;
        if (example.category) {
          queryExamplesSection += `   - Category: ${example.category}\n`;
        }
        if (example.summary) {
          queryExamplesSection += `   - Summary: ${example.summary}\n`;
        }
        queryExamplesSection += `\n`;
      });
      
      queryExamplesSection += `These examples show the variety of queries this system handles. Use them to understand the query patterns and adapt the prompt accordingly.\n`;
    }
    
    const metaPrompt = `You are a prompt engineering expert. Given the following base prompt and enhanced context, generate an optimized system prompt for the ${phase} phase.

**Base System Prompt:**
${basePrompt}

**Enhanced Context (with examples and similar executions):**
${enhancedPrompt}${queryExamplesSection}
**Current User Query:**
${userQuery}

**Your Task:**
Generate an optimized system prompt that:
1. Preserves the core instructions from the base prompt
2. Effectively incorporates the few-shot examples
3. Leverages context from similar executions
4. Adapts to the specific user query type and patterns (as shown in the real query examples)
5. Maintains clarity and focus
6. Uses insights from the diverse query examples to handle similar query patterns effectively

**Guidelines:**
- If the current query is a "list" type (like "list inspections"), ensure the prompt emphasizes retrieval and organization
- If the current query is a "create" type (like "create shipment"), ensure the prompt emphasizes step-by-step creation and validation
- If the current query is an "analyze" type, ensure the prompt emphasizes analysis and reporting
- Adapt the prompt structure based on the query complexity and type
- Keep the prompt concise but comprehensive

**Optimized System Prompt:**`;
    
    logger.debug(`[PromptEnhancer] Meta-prompt length: ${metaPrompt.length} characters`);

    // Try to get a valid agent config for meta-prompting
    let agentConfigId: string | null = null;
    
    // Strategy 1: Try to get agent config from orchestrator's config
    try {
      const orchestrator = await Orchestrator.findById(orchestratorId);
      if (orchestrator?.config?.agentConfigs) {
        // Try to use the agent config for the current phase, or any available phase
        const phaseMap: Record<string, string> = {
          thought: orchestrator.config.agentConfigs.thought,
          plan: orchestrator.config.agentConfigs.plan,
          execution: orchestrator.config.agentConfigs.execute,
          summary: orchestrator.config.agentConfigs.summary,
        };
        
        // Try current phase first, then fallback to other phases
        agentConfigId = phaseMap[phase] || 
                       phaseMap.thought || 
                       phaseMap.plan || 
                       phaseMap.execution || 
                       phaseMap.summary || 
                       null;
        
        // Verify the agent config exists and is enabled
        if (agentConfigId) {
          const agentConfig = await AgentConfig.findById(agentConfigId);
          if (!agentConfig || !agentConfig.isEnabled) {
            agentConfigId = null;
          }
        }
      }
    } catch (error: any) {
      logger.debug('[PromptEnhancer] Failed to get agent config from orchestrator:', error.message);
    }
    
    // Strategy 2: Try config.metaPromptingAgentConfigId if available
    if (!agentConfigId && config.metaPromptingAgentConfigId) {
      try {
        const agentConfig = await AgentConfig.findById(config.metaPromptingAgentConfigId);
        if (agentConfig && agentConfig.isEnabled) {
          agentConfigId = config.metaPromptingAgentConfigId;
        }
      } catch (error: any) {
        logger.debug('[PromptEnhancer] Meta-prompting agent config from config not found or disabled');
      }
    }
    
    // Strategy 3: Try to get any enabled agent config as fallback
    if (!agentConfigId) {
      try {
        const enabledConfig = await AgentConfig.findOne({ isEnabled: true });
        if (enabledConfig && enabledConfig._id) {
          agentConfigId = String(enabledConfig._id);
          logger.debug('[PromptEnhancer] Using fallback enabled agent config for meta-prompting');
        }
      } catch (error: any) {
        logger.debug('[PromptEnhancer] No enabled agent configs found');
      }
    }
    
    if (!agentConfigId) {
      logger.warn('[PromptEnhancer] No valid agent config found for meta-prompting, skipping LLM enhancement');
      logger.debug(`[PromptEnhancer] Meta-prompting skipped - no agent config available`);
      return enhancedPrompt;
    }
    
    logger.info(`[PromptEnhancer] Using agent config ${agentConfigId} for meta-prompting`);
    logger.debug(`[PromptEnhancer] Calling execute_ai_call with meta-prompt (length: ${metaPrompt.length})`);
    
    const result = await callMcpTool(
      config.agentMcpServerUrl,
      'execute_ai_call',
      {
        agentConfigId,
        messages: [
          {
            role: 'user',
            content: metaPrompt,
          },
        ],
        temperature: 0.7,
        maxTokens: 2000,
      },
      { timeout: 10000 }
    );
    
    // Check for errors first
    if (!result.success || result.error) {
      logger.warn('[PromptEnhancer] Meta-prompting failed:', result.error?.message || 'Unknown error');
      logger.debug(`[PromptEnhancer] Meta-prompting error details:`, {
        success: result.success,
        errorCode: result.error?.code,
        errorMessage: result.error?.message,
      });
      return enhancedPrompt;
    }
    
    logger.debug(`[PromptEnhancer] Meta-prompting API call succeeded, validating response`);
    
    // Check if data contains an error message
    if (result.data) {
      const dataStr = typeof result.data === 'string' 
        ? result.data 
        : JSON.stringify(result.data);
      
      // Check for specific error patterns (not generic "error" substring)
      const errorPatterns = [
        'Agent config not found',
        'Error:',
        'error occurred',
        'failed to',
        'not found:',
        'invalid',
        'unauthorized',
      ];
      
      const hasError = errorPatterns.some(pattern => 
        dataStr.toLowerCase().includes(pattern.toLowerCase())
      );
      
      if (hasError) {
        logger.warn('[PromptEnhancer] Meta-prompting returned error pattern, skipping LLM enhancement');
        logger.debug(`[PromptEnhancer] Error pattern detected in response: ${dataStr.substring(0, 200)}`);
        return enhancedPrompt;
      }
      
      // Extract the generated prompt from response
      let generatedPrompt: string | null = null;
      
      if (typeof result.data === 'string') {
        generatedPrompt = result.data;
        logger.debug(`[PromptEnhancer] Response is string, length: ${generatedPrompt.length}`);
      } else if (result.data && typeof result.data === 'object') {
        // Try different possible response structures
        generatedPrompt = result.data.content || 
                         result.data.text || 
                         result.data.enhancedPrompt ||
                         result.data.message ||
                         (typeof result.data === 'object' && 'content' in result.data && typeof result.data.content === 'string' ? result.data.content : null);
        
        if (!generatedPrompt) {
          // Try to extract from nested structures
          const dataStr = JSON.stringify(result.data);
          logger.debug(`[PromptEnhancer] Response structure: ${dataStr.substring(0, 500)}`);
          
          // Last resort: try to find any string value that looks like a prompt
          const findPromptInObject = (obj: any): string | null => {
            if (typeof obj === 'string' && obj.length > 50) {
              return obj;
            }
            if (typeof obj === 'object' && obj !== null) {
              for (const key in obj) {
                const value = obj[key];
                if (typeof value === 'string' && value.length > 50 && !value.toLowerCase().includes('error')) {
                  return value;
                }
                if (typeof value === 'object') {
                  const found = findPromptInObject(value);
                  if (found) return found;
                }
              }
            }
            return null;
          };
          
          generatedPrompt = findPromptInObject(result.data);
        }
        
        if (generatedPrompt) {
          logger.debug(`[PromptEnhancer] Extracted prompt from response object, length: ${generatedPrompt.length}`);
        } else {
          logger.warn(`[PromptEnhancer] Could not extract prompt from response object structure`);
          logger.debug(`[PromptEnhancer] Full response data: ${JSON.stringify(result.data).substring(0, 1000)}`);
        }
      }
      
      // Validate response structure and content
      if (generatedPrompt) {
        const isValidPrompt = generatedPrompt.length > 50 && 
          !generatedPrompt.toLowerCase().includes('agent config not found') &&
          !generatedPrompt.toLowerCase().startsWith('error') &&
          generatedPrompt.trim().length > 0;
        
        if (isValidPrompt) {
          logger.info(`[PromptEnhancer] Successfully generated enhanced prompt via meta-prompting (length: ${generatedPrompt.length})`);
          logger.debug(`[PromptEnhancer] Generated prompt preview: ${generatedPrompt.substring(0, 200)}...`);
          return generatedPrompt;
        } else {
          logger.warn(`[PromptEnhancer] Generated prompt validation failed (length: ${generatedPrompt.length}, starts with: "${generatedPrompt.substring(0, 50)}")`);
        }
      } else {
        logger.warn(`[PromptEnhancer] Could not extract prompt from response`);
      }
    }
    
    // Fallback to enhanced prompt without LLM refinement
    logger.warn('[PromptEnhancer] Meta-prompting failed, using enhanced prompt without LLM refinement');
    logger.debug(`[PromptEnhancer] Fallback: returning enhanced prompt (length: ${enhancedPrompt.length}) without LLM refinement`);
    return enhancedPrompt;
  } catch (error: any) {
    logger.error('[PromptEnhancer] Error in meta-prompting:', error);
    // Don't throw - gracefully fallback to enhanced prompt
    return enhancedPrompt;
  }
}

/**
 * Get base prompt for a phase (from agent config or default)
 */
export async function getBasePrompt(
  agentConfigId: string,
  phase: 'thought' | 'plan' | 'execution' | 'summary'
): Promise<string> {
  try {
    // TODO: Fetch from AgentConfig model
    // For now, return default prompts
    
    const defaultPrompts: Record<string, string> = {
      thought: `You are an expert reasoning assistant. Analyze the user's query and generate thoughtful considerations about the task.`,
      plan: `You are a planning expert. Create a detailed, step-by-step plan to accomplish the task.`,
      execution: `You are an execution expert. Execute the plan step by step, using available tools as needed.`,
      summary: `You are a summarization expert. Provide a clear, concise summary of the execution results.`,
    };
    
    return defaultPrompts[phase] || defaultPrompts.thought;
  } catch (error: any) {
    logger.error('[PromptEnhancer] Error getting base prompt:', error);
    throw error;
  }
}

