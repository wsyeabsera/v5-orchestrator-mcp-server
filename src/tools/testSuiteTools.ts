import { z } from 'zod';
import { zodToJsonSchema } from 'zod-to-json-schema';
import { TestSuite, TestPrompt } from '../models/index.js';
import {
  createSuccessResponse,
  createErrorResponse,
  handleToolError,
  getHandler,
} from '../utils/toolHelpers.js';
import {
  createTestSuiteSchema,
  getTestSuiteSchema,
  listTestSuitesSchema,
  updateTestSuiteSchema,
  deleteTestSuiteSchema,
} from './schemas/testSuiteSchemas.js';
import { logger } from '../utils/logger.js';

// ========== TestSuite Management Tools ==========
export const testSuiteTools = {
  create_test_suite: {
    description: 'Create a new test suite with test cases',
    inputSchema: zodToJsonSchema(createTestSuiteSchema, { $refStrategy: 'none' }),
    handler: async (args: z.infer<typeof createTestSuiteSchema>) => {
      try {
        const validatedArgs = createTestSuiteSchema.parse(args);
        
        // Generate unique suiteId
        const suiteId = `suite_${Date.now()}_${Math.random().toString(36).substring(7)}`;
        
        // Validate all promptId references exist
        const promptIds = validatedArgs.testCases.map(tc => tc.promptId);
        const prompts = await TestPrompt.find({ promptId: { $in: promptIds } });
        const foundPromptIds = new Set(prompts.map(p => p.promptId));
        
        const missingPrompts = promptIds.filter(id => !foundPromptIds.has(id));
        if (missingPrompts.length > 0) {
          return createErrorResponse(`TestPrompts not found: ${missingPrompts.join(', ')}`);
        }
        
        // Create a map of prompts for quick lookup
        const promptMap = new Map(prompts.map(p => [p.promptId, p]));
        
        // Process test cases: fetch queries and generate IDs if needed
        const testCases = validatedArgs.testCases.map((tc, index) => {
          const prompt = promptMap.get(tc.promptId);
          if (!prompt) {
            throw new Error(`Prompt not found: ${tc.promptId}`);
          }
          
          return {
            id: tc.id || `tc_${String(index + 1).padStart(3, '0')}`,
            promptId: tc.promptId,
            query: prompt.query, // Duplicate from TestPrompt
            expectedOutcome: tc.expectedOutcome,
            metadata: tc.metadata,
          };
        });
        
        // Check for duplicate test case IDs
        const testCaseIds = testCases.map(tc => tc.id);
        const uniqueIds = new Set(testCaseIds);
        if (testCaseIds.length !== uniqueIds.size) {
          return createErrorResponse('Duplicate test case IDs found in suite');
        }
        
        const suite = await TestSuite.create({
          suiteId,
          name: validatedArgs.name,
          description: validatedArgs.description,
          category: validatedArgs.category,
          version: validatedArgs.version || 'v1.0',
          testCases,
          metadata: validatedArgs.metadata,
        });
        
        logger.info(`[create_test_suite] Created suite: ${suiteId} with ${testCases.length} test cases`);
        
        return createSuccessResponse(suite);
      } catch (error: any) {
        logger.error('[create_test_suite] Error:', error);
        return handleToolError(error, 'creating test suite');
      }
    },
  },

  get_test_suite: {
    description: 'Get a test suite by suiteId',
    inputSchema: zodToJsonSchema(getTestSuiteSchema, { $refStrategy: 'none' }),
    handler: async (args: z.infer<typeof getTestSuiteSchema>) => {
      try {
        const validatedArgs = getTestSuiteSchema.parse(args);
        return getHandler(TestSuite, { suiteId: validatedArgs.suiteId }, validatedArgs.suiteId, 'TestSuite');
      } catch (error: any) {
        return handleToolError(error, 'getting test suite');
      }
    },
  },

  list_test_suites: {
    description: 'List test suites with optional filters',
    inputSchema: zodToJsonSchema(listTestSuitesSchema, { $refStrategy: 'none' }),
    handler: async (args: z.infer<typeof listTestSuitesSchema>) => {
      try {
        const validatedArgs = listTestSuitesSchema.parse(args);
        const {
          category,
          version,
          tags,
          limit = 50,
          skip = 0,
          sortBy = 'createdAt',
          sortOrder = 'desc',
        } = validatedArgs;
        
        // Build filter
        const filter: Record<string, any> = {};
        if (category) {
          filter.category = category;
        }
        if (version) {
          filter.version = version;
        }
        if (tags && tags.length > 0) {
          filter['metadata.tags'] = { $in: tags };
        }
        
        // Build sort
        const sort: Record<string, 1 | -1> = {};
        if (sortBy === 'name') {
          sort.name = sortOrder === 'asc' ? 1 : -1;
        } else if (sortBy === 'testCaseCount') {
          // Sort by testCases array length
          // Note: MongoDB doesn't support sorting by array length directly in a simple way
          // We'll sort by createdAt and calculate testCaseCount in the response
          sort.createdAt = sortOrder === 'asc' ? 1 : -1;
        } else {
          sort.createdAt = sortOrder === 'asc' ? 1 : -1;
        }
        
        const suites = await TestSuite.find(filter)
          .sort(sort)
          .limit(limit)
          .skip(skip)
          .lean();
        
        const total = await TestSuite.countDocuments(filter);
        
        logger.info(`[list_test_suites] Found ${suites.length} suites (total: ${total})`);
        
        return createSuccessResponse({
          suites,
          total,
          limit,
          skip,
          hasMore: skip + limit < total,
        });
      } catch (error: any) {
        logger.error('[list_test_suites] Error:', error);
        return handleToolError(error, 'listing test suites');
      }
    },
  },

  update_test_suite: {
    description: 'Update an existing test suite',
    inputSchema: zodToJsonSchema(updateTestSuiteSchema, { $refStrategy: 'none' }),
    handler: async (args: z.infer<typeof updateTestSuiteSchema>) => {
      try {
        const validatedArgs = updateTestSuiteSchema.parse(args);
        const { suiteId, ...updateData } = validatedArgs;
        
        // If testCases are being updated, validate promptIds
        if (updateData.testCases) {
          const promptIds = updateData.testCases.map(tc => tc.promptId);
          const prompts = await TestPrompt.find({ promptId: { $in: promptIds } });
          const foundPromptIds = new Set(prompts.map(p => p.promptId));
          
          const missingPrompts = promptIds.filter(id => !foundPromptIds.has(id));
          if (missingPrompts.length > 0) {
            return createErrorResponse(`TestPrompts not found: ${missingPrompts.join(', ')}`);
          }
          
          // Create a map of prompts for quick lookup
          const promptMap = new Map(prompts.map(p => [p.promptId, p]));
          
          // Process test cases: fetch queries
          const testCases = updateData.testCases.map((tc, index) => {
            const prompt = promptMap.get(tc.promptId);
            if (!prompt) {
              throw new Error(`Prompt not found: ${tc.promptId}`);
            }
            
            return {
              id: tc.id || `tc_${String(index + 1).padStart(3, '0')}`,
              promptId: tc.promptId,
              query: prompt.query, // Duplicate from TestPrompt
              expectedOutcome: tc.expectedOutcome,
              metadata: tc.metadata,
            };
          });
          
          // Check for duplicate test case IDs
          const testCaseIds = testCases.map(tc => tc.id);
          const uniqueIds = new Set(testCaseIds);
          if (testCaseIds.length !== uniqueIds.size) {
            return createErrorResponse('Duplicate test case IDs found in suite');
          }
          
          updateData.testCases = testCases;
        }
        
        const suite = await TestSuite.findOneAndUpdate(
          { suiteId },
          updateData,
          { new: true, runValidators: true }
        );
        
        if (!suite) {
          return createErrorResponse(`TestSuite not found: ${suiteId}`);
        }
        
        logger.info(`[update_test_suite] Updated suite: ${suiteId}`);
        
        return createSuccessResponse(suite);
      } catch (error: any) {
        logger.error('[update_test_suite] Error:', error);
        return handleToolError(error, 'updating test suite');
      }
    },
  },

  delete_test_suite: {
    description: 'Delete a test suite',
    inputSchema: zodToJsonSchema(deleteTestSuiteSchema, { $refStrategy: 'none' }),
    handler: async (args: z.infer<typeof deleteTestSuiteSchema>) => {
      try {
        const validatedArgs = deleteTestSuiteSchema.parse(args);
        const suite = await TestSuite.findOneAndDelete({ suiteId: validatedArgs.suiteId });
        
        if (!suite) {
          return createErrorResponse(`TestSuite not found: ${validatedArgs.suiteId}`);
        }
        
        logger.info(`[delete_test_suite] Deleted suite: ${validatedArgs.suiteId}`);
        
        return createSuccessResponse({
          message: 'TestSuite deleted successfully',
          suite,
        });
      } catch (error: any) {
        logger.error('[delete_test_suite] Error:', error);
        return handleToolError(error, 'deleting test suite');
      }
    },
  },
};

