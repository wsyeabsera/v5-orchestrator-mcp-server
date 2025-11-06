import { z } from 'zod';
import { zodToJsonSchema } from 'zod-to-json-schema';
import { TestPrompt } from '../models/index.js';
import {
  createSuccessResponse,
  createErrorResponse,
  handleToolError,
  getHandler,
} from '../utils/toolHelpers.js';
import {
  createTestPromptSchema,
  getTestPromptSchema,
  listTestPromptsSchema,
  updateTestPromptSchema,
  deleteTestPromptSchema,
  bulkDeleteTestPromptsSchema,
  bulkCreateTestPromptsSchema,
} from './schemas/testPromptSchemas.js';
import { logger } from '../utils/logger.js';

// ========== TestPrompt Management Tools ==========
export const testPromptTools = {
  create_test_prompt: {
    description: 'Create a new test prompt with metadata and expected outcomes',
    inputSchema: zodToJsonSchema(createTestPromptSchema, { $refStrategy: 'none' }),
    handler: async (args: z.infer<typeof createTestPromptSchema>) => {
      try {
        const validatedArgs = createTestPromptSchema.parse(args);
        
        // Generate unique promptId
        const promptId = `prompt_${Date.now()}_${Math.random().toString(36).substring(7)}`;
        
        // Initialize stats
        const stats = {
          executionCount: 0,
          successCount: 0,
          failureCount: 0,
          averageLatency: 0,
        };
        
        const prompt = await TestPrompt.create({
          promptId,
          ...validatedArgs,
          stats,
        });
        
        logger.info(`[create_test_prompt] Created prompt: ${promptId}`);
        
        return createSuccessResponse(prompt);
      } catch (error: any) {
        logger.error('[create_test_prompt] Error:', error);
        return handleToolError(error, 'creating test prompt');
      }
    },
  },

  get_test_prompt: {
    description: 'Get a test prompt by promptId',
    inputSchema: zodToJsonSchema(getTestPromptSchema, { $refStrategy: 'none' }),
    handler: async (args: z.infer<typeof getTestPromptSchema>) => {
      try {
        const validatedArgs = getTestPromptSchema.parse(args);
        return getHandler(TestPrompt, { promptId: validatedArgs.promptId }, validatedArgs.promptId, 'TestPrompt');
      } catch (error: any) {
        return handleToolError(error, 'getting test prompt');
      }
    },
  },

  list_test_prompts: {
    description: 'List test prompts with optional filters',
    inputSchema: zodToJsonSchema(listTestPromptsSchema, { $refStrategy: 'none' }),
    handler: async (args: z.infer<typeof listTestPromptsSchema>) => {
      try {
        const validatedArgs = listTestPromptsSchema.parse(args);
        const {
          categories,
          tags,
          version,
          difficulty,
          priority,
          source,
          limit = 50,
          skip = 0,
          sortBy = 'createdAt',
          sortOrder = 'desc',
        } = validatedArgs;
        
        // Enforce maximum limit to prevent extremely large responses
        const maxLimit = 1000;
        const effectiveLimit = Math.min(limit, maxLimit);
        
        // Build filter
        const filter: Record<string, any> = {};
        if (categories && categories.length > 0) {
          filter.categories = { $in: categories };
        }
        if (tags && tags.length > 0) {
          filter.tags = { $in: tags };
        }
        if (version) {
          filter.version = version;
        }
        if (difficulty) {
          filter['metadata.difficulty'] = difficulty;
        }
        if (priority) {
          filter['metadata.priority'] = priority;
        }
        if (source) {
          filter['metadata.source'] = source;
        }
        
        // Build sort
        const sort: Record<string, 1 | -1> = {};
        if (sortBy === 'lastExecutedAt') {
          sort['stats.lastExecutedAt'] = sortOrder === 'asc' ? 1 : -1;
        } else if (sortBy === 'executionCount') {
          sort['stats.executionCount'] = sortOrder === 'asc' ? 1 : -1;
        } else {
          sort.createdAt = sortOrder === 'asc' ? 1 : -1;
        }
        
        // Add timeout handling and performance monitoring
        const startTime = Date.now();
        
        const [prompts, total] = await Promise.all([
          TestPrompt.find(filter)
            .sort(sort)
            .limit(effectiveLimit)
            .skip(skip)
            .lean(),
          TestPrompt.countDocuments(filter),
        ]);
        
        const queryTime = Date.now() - startTime;
        
        if (queryTime > 5000) {
          logger.warn(`[list_test_prompts] Slow query: ${queryTime}ms`);
        }
        
        // Ensure response is serializable
        const response = {
          success: true,
          data: {
            prompts: prompts.map(p => ({
              ...p,
              _id: p._id?.toString(),
            })),
            total,
            limit: effectiveLimit,
            skip,
            hasMore: skip + effectiveLimit < total,
            queryTime: `${queryTime}ms`,
          },
        };
        
        logger.info(`[list_test_prompts] Found ${prompts.length} prompts (total: ${total}) in ${queryTime}ms`);
        
        return createSuccessResponse(response);
      } catch (error: any) {
        logger.error('[list_test_prompts] Error:', error);
        
        // Check for specific error types
        if (error.message?.includes('timeout') || error.name === 'MongoTimeoutError') {
          return createErrorResponse('Query timed out. Try reducing limit or adding filters.');
        }
        
        if (error.name === 'MongoError' || error.name === 'MongoServerError') {
          return createErrorResponse(`Database error: ${error.message}`);
        }
        
        return handleToolError(error, 'listing test prompts');
      }
    },
  },

  update_test_prompt: {
    description: 'Update an existing test prompt',
    inputSchema: zodToJsonSchema(updateTestPromptSchema, { $refStrategy: 'none' }),
    handler: async (args: z.infer<typeof updateTestPromptSchema>) => {
      try {
        const validatedArgs = updateTestPromptSchema.parse(args);
        const { promptId, ...updateData } = validatedArgs;
        
        // Don't allow updating stats directly - it's not in the schema anyway
        const updateFields: Record<string, any> = {};
        Object.keys(updateData).forEach(key => {
          if (key !== 'stats') {
            updateFields[key] = (updateData as any)[key];
          }
        });
        
        const prompt = await TestPrompt.findOneAndUpdate(
          { promptId },
          updateFields,
          { new: true, runValidators: true }
        );
        
        if (!prompt) {
          return createErrorResponse(`TestPrompt not found: ${promptId}`);
        }
        
        logger.info(`[update_test_prompt] Updated prompt: ${promptId}`);
        
        return createSuccessResponse(prompt);
      } catch (error: any) {
        logger.error('[update_test_prompt] Error:', error);
        return handleToolError(error, 'updating test prompt');
      }
    },
  },

  delete_test_prompt: {
    description: 'Delete a test prompt',
    inputSchema: zodToJsonSchema(deleteTestPromptSchema, { $refStrategy: 'none' }),
    handler: async (args: z.infer<typeof deleteTestPromptSchema>) => {
      try {
        const validatedArgs = deleteTestPromptSchema.parse(args);
        const prompt = await TestPrompt.findOneAndDelete({ promptId: validatedArgs.promptId });
        
        if (!prompt) {
          return createErrorResponse(`TestPrompt not found: ${validatedArgs.promptId}`);
        }
        
        logger.info(`[delete_test_prompt] Deleted prompt: ${validatedArgs.promptId}`);
        
        return createSuccessResponse({
          success: true,
          message: 'TestPrompt deleted successfully',
          data: { prompt },
        });
      } catch (error: any) {
        logger.error('[delete_test_prompt] Error:', error);
        return handleToolError(error, 'deleting test prompt');
      }
    },
  },

  bulk_delete_test_prompts: {
    description: 'Delete multiple test prompts based on filters or specific IDs',
    inputSchema: zodToJsonSchema(bulkDeleteTestPromptsSchema, { $refStrategy: 'none' }),
    handler: async (args: z.infer<typeof bulkDeleteTestPromptsSchema>) => {
      try {
        const validatedArgs = bulkDeleteTestPromptsSchema.parse(args);
        const {
          categories,
          tags,
          version,
          difficulty,
          priority,
          source,
          promptIds,
          dryRun = false,
          confirmation,
          limit = 100,
        } = validatedArgs;

        // Build filter (same logic as list_test_prompts)
        const filter: Record<string, any> = {};
        
        if (promptIds && promptIds.length > 0) {
          // If specific IDs provided, use those
          filter.promptId = { $in: promptIds };
        } else {
          // Otherwise use filter criteria
          if (categories && categories.length > 0) {
            filter.categories = { $in: categories };
          }
          if (tags && tags.length > 0) {
            filter.tags = { $in: tags };
          }
          if (version) {
            filter.version = version;
          }
          if (difficulty) {
            filter['metadata.difficulty'] = difficulty;
          }
          if (priority) {
            filter['metadata.priority'] = priority;
          }
          if (source) {
            filter['metadata.source'] = source;
          }
        }

        // Count matching prompts
        const count = await TestPrompt.countDocuments(filter);
        
        if (count === 0) {
          return createSuccessResponse({
            success: true,
            message: 'No test prompts found matching the criteria',
            data: {
              deleted: 0,
              total: 0,
            },
          });
        }

        // Safety check: require confirmation for large deletions
        if (!dryRun && count > 10 && !confirmation) {
          const expectedConfirmation = `DELETE ${count} TEST PROMPTS`;
          return createErrorResponse(
            JSON.stringify({
              requiresConfirmation: true,
              message: `⚠️ Warning: This will delete ${count} test prompts. This action cannot be undone.`,
              expectedConfirmation,
              count,
            })
          );
        }

        // Verify confirmation if provided
        if (!dryRun && count > 10) {
          const expectedConfirmation = `DELETE ${count} TEST PROMPTS`;
          if (confirmation !== expectedConfirmation) {
            return createErrorResponse(
              JSON.stringify({
                requiresConfirmation: true,
                message: `Invalid confirmation. Expected: ${expectedConfirmation}`,
                expectedConfirmation,
                count,
              })
            );
          }
        }

        if (dryRun) {
          // Return count without deleting
          return createSuccessResponse({
            success: true,
            message: `Dry run: Would delete ${count} test prompts`,
            data: {
              wouldDelete: count,
              total: count,
              dryRun: true,
            },
          });
        }

        // Perform deletion with limit
        const deleteFilter = { ...filter };
        const result = await TestPrompt.deleteMany(deleteFilter);
        
        // Note: MongoDB deleteMany doesn't support limit directly, so we need to handle it differently
        // For now, we'll delete all matching, but log a warning if it exceeds limit
        if (result.deletedCount > limit) {
          logger.warn(`[bulk_delete_test_prompts] Deleted ${result.deletedCount} prompts, exceeding limit of ${limit}`);
        }
        
        logger.info(`[bulk_delete_test_prompts] Deleted ${result.deletedCount} prompts`);

        return createSuccessResponse({
          success: true,
          message: `Successfully deleted ${result.deletedCount} test prompts`,
          data: {
            deleted: result.deletedCount,
            total: count,
          },
        });
      } catch (error: any) {
        logger.error('[bulk_delete_test_prompts] Error:', error);
        return handleToolError(error, 'bulk deleting test prompts');
      }
    },
  },

  bulk_create_test_prompts: {
    description: 'Create multiple test prompts at once',
    inputSchema: zodToJsonSchema(bulkCreateTestPromptsSchema, { $refStrategy: 'none' }),
    handler: async (args: z.infer<typeof bulkCreateTestPromptsSchema>) => {
      try {
        const validatedArgs = bulkCreateTestPromptsSchema.parse(args);
        const { prompts, skipDuplicates = false } = validatedArgs;
        
        const results: Array<{ promptId: string; created?: boolean; skipped?: boolean; error?: string }> = [];
        const errors: Array<{ query: string; error: string }> = [];
        
        for (const promptData of prompts) {
          try {
            // Check for duplicates if skipDuplicates is true
            if (skipDuplicates) {
              const existing = await TestPrompt.findOne({
                query: promptData.query,
                categories: { $all: promptData.categories },
              });
              if (existing) {
                results.push({ promptId: existing.promptId, skipped: true });
                continue;
              }
            }
            
            const promptId = `prompt_${Date.now()}_${Math.random().toString(36).substring(7)}`;
            const stats = {
              executionCount: 0,
              successCount: 0,
              failureCount: 0,
              averageLatency: 0,
            };
            
            const prompt = await TestPrompt.create({
              promptId,
              ...promptData,
              stats,
            });
            
            results.push({ promptId, created: true });
          } catch (error: any) {
            const errorMsg = error.message || 'Unknown error';
            errors.push({ query: promptData.query || 'Unknown', error: errorMsg });
            results.push({ promptId: '', error: errorMsg });
          }
        }
      
      const created = results.filter(r => r.created).length;
      const skipped = results.filter(r => r.skipped).length;
      
      logger.info(`[bulk_create_test_prompts] Created ${created}, skipped ${skipped}, errors ${errors.length}`);
      
      return createSuccessResponse({
        success: true,
        message: `Created ${created} prompts${skipped > 0 ? `, skipped ${skipped} duplicates` : ''}${errors.length > 0 ? `, ${errors.length} errors` : ''}`,
        data: {
          created,
          skipped,
          errors: errors.length,
          total: prompts.length,
          results: results.filter(r => r.created || r.skipped),
          errorDetails: errors.length > 0 ? errors : undefined,
        },
      });
      } catch (error: any) {
        logger.error('[bulk_create_test_prompts] Error:', error);
        return handleToolError(error, 'bulk creating test prompts');
      }
    },
  },
};

