import { z } from 'zod';
import { zodToJsonSchema } from 'zod-to-json-schema';
import { extractPatterns } from '../services/patternExtractor.js';
import { ExecutionPattern } from '../models/ExecutionPattern.js';
import {
  createSuccessResponse,
  handleToolError,
} from '../utils/toolHelpers.js';

const extractPatternsSchema = z.object({
  orchestratorId: z.string().optional().describe('Orchestrator ID (optional, if not provided extracts from all orchestrators)'),
  startDate: z.string().optional().describe('Start date (ISO 8601)'),
  endDate: z.string().optional().describe('End date (ISO 8601)'),
});

export const patternTools = {
  extract_patterns: {
    description: 'Extract patterns from execution history',
    inputSchema: zodToJsonSchema(extractPatternsSchema, { $refStrategy: 'none' }),
    handler: async (args: z.infer<typeof extractPatternsSchema>) => {
      try {
        const dateRange = args.startDate && args.endDate
          ? { start: new Date(args.startDate), end: new Date(args.endDate) }
          : undefined;
        
        const patterns = await extractPatterns(args.orchestratorId || undefined, dateRange);
        
        // Store patterns in database
        for (const pattern of patterns) {
          await ExecutionPattern.findOneAndUpdate(
            { name: pattern.name },
            pattern,
            { upsert: true, new: true }
          );
        }
        
        return createSuccessResponse({
          extracted: patterns.length,
          patterns: patterns.map(p => ({
            name: p.name,
            patternType: p.patternType,
            statistics: p.statistics,
            recommendations: p.recommendations,
          })),
        });
      } catch (error: any) {
        return handleToolError(error, 'extracting patterns');
      }
    },
  },
  
  list_patterns: {
    description: 'List stored patterns',
    inputSchema: zodToJsonSchema(z.object({
      orchestratorId: z.string().optional(),
      patternType: z.enum(['success', 'failure', 'optimization']).optional(),
    }), { $refStrategy: 'none' }),
    handler: async (args: any) => {
      try {
        const filter: any = {};
        if (args.orchestratorId) filter.orchestratorId = args.orchestratorId;
        if (args.patternType) filter.patternType = args.patternType;
        
        const patterns = await ExecutionPattern.find(filter).sort({ lastSeen: -1 });
        
        return createSuccessResponse({
          total: patterns.length,
          patterns,
        });
      } catch (error: any) {
        return handleToolError(error, 'listing patterns');
      }
    },
  },
};

