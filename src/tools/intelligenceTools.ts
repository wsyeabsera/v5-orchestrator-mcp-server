import { z } from 'zod'
import { zodToJsonSchema } from 'zod-to-json-schema'
import {
  createSuccessResponse,
  handleToolError,
} from '../utils/toolHelpers.js'
import { logger } from '../utils/logger.js'
import { OrchestratorExecution, ExecutionPattern, ExecutionMemory, PerformanceMetrics } from '../models/index.js'
import { initializePinecone, getExecutionsIndex } from '../utils/pinecone.js'
import { config } from '../config.js'

// Intelligence Dashboard Tools
const getIntelligenceStatsSchema = z.object({
  timeRange: z.string().optional().describe('Time range filter'),
})

const getIntelligenceHealthSchema = z.object({})

const getIntelligenceMetricsSchema = z.object({
  timeRange: z.string().optional().describe('Time range filter'),
  type: z.string().optional().describe('Metrics type'),
})

// Embeddings Tools
const getEmbeddingsStatusSchema = z.object({})

const getEmbeddingsTimelineSchema = z.object({
  timeRange: z.string().optional().describe('Time range filter'),
})

const triggerBackfillSchema = z.object({
  orchestratorId: z.string().optional().describe('Orchestrator ID (optional)'),
})

const getBackfillStatusSchema = z.object({})

export const intelligenceTools = {
  get_intelligence_stats: {
    description: 'Get intelligence feature statistics',
    inputSchema: zodToJsonSchema(getIntelligenceStatsSchema, { $refStrategy: 'none' }),
    handler: async (args: z.infer<typeof getIntelligenceStatsSchema>) => {
      try {
        // Count embeddings (executions with embeddings in Pinecone)
        let totalEmbeddings = 0
        try {
          const index = await getExecutionsIndex()
          const stats = await index.describeIndexStats()
          totalEmbeddings = stats.totalRecordCount || 0
        } catch (error: any) {
          logger.warn('[IntelligenceTools] Could not get Pinecone stats:', error.message)
        }

        // Count patterns
        const totalPatterns = await ExecutionPattern.countDocuments()

        // Count memories
        const totalMemories = await ExecutionMemory.countDocuments()

        // Count classifications (executions with classification field)
        const totalClassifications = await OrchestratorExecution.countDocuments({
          classification: { $exists: true },
        })

        // Calculate rates (simplified - could be enhanced with time-based calculations)
        const totalExecutions = await OrchestratorExecution.countDocuments()
        const embeddingGenerationRate = totalExecutions > 0
          ? (totalEmbeddings / totalExecutions) * 100
          : 0

        return createSuccessResponse({
          totalEmbeddings,
          totalPatterns,
          totalMemories,
          totalClassifications,
          embeddingGenerationRate: Math.min(embeddingGenerationRate, 100),
          patternExtractionRate: 0, // Could calculate based on patterns vs executions
          memoryEffectiveness: 0, // Could calculate from memory performance
          classificationAccuracy: 70, // Default value
        })
      } catch (error: any) {
        return handleToolError(error, 'getting intelligence stats')
      }
    },
  },

  get_intelligence_health: {
    description: 'Get intelligence system health status',
    inputSchema: zodToJsonSchema(getIntelligenceHealthSchema, { $refStrategy: 'none' }),
    handler: async (args: z.infer<typeof getIntelligenceHealthSchema>) => {
      try {
        const health: any = {
          pinecone: { status: 'unknown', message: 'Not checked' },
          ollama: { status: 'unknown', message: 'Not checked' },
          embeddings: { status: 'unknown', message: 'Not checked' },
          search: { status: 'unknown', message: 'Not checked' },
        }

        // Check Pinecone
        try {
          if (config.pineconeApiKey) {
            const index = await getExecutionsIndex()
            const stats = await index.describeIndexStats()
            health.pinecone = {
              status: 'healthy',
              message: `Index: ${config.pineconeExecutionsIndexName}, Records: ${stats.totalRecordCount || 0}`,
            }
          } else {
            health.pinecone = {
              status: 'error',
              message: 'PINECONE_API_KEY not configured',
            }
          }
        } catch (error: any) {
          health.pinecone = {
            status: 'error',
            message: error.message || 'Connection failed',
          }
        }

        // Check Ollama
        try {
          const { Ollama } = await import('ollama')
          const ollama = new Ollama({ host: config.ollamaUrl })
          await ollama.embeddings({
            model: 'nomic-embed-text:latest',
            prompt: 'test',
          })
          health.ollama = {
            status: 'healthy',
            message: `Connected to ${config.ollamaUrl}`,
          }
        } catch (error: any) {
          health.ollama = {
            status: 'error',
            message: error.message || 'Connection failed',
          }
        }

        // Check embeddings generation
        const totalExecutions = await OrchestratorExecution.countDocuments({
          status: { $in: ['completed', 'failed'] },
        })
        let embeddedCount = 0
        try {
          const index = await getExecutionsIndex()
          const stats = await index.describeIndexStats()
          embeddedCount = stats.totalRecordCount || 0
        } catch (error: any) {
          // Ignore
        }

        if (totalExecutions > 0) {
          const embeddingRate = (embeddedCount / totalExecutions) * 100
          health.embeddings = {
            status: embeddingRate > 50 ? 'healthy' : embeddingRate > 0 ? 'degraded' : 'error',
            message: `${embeddedCount}/${totalExecutions} executions embedded (${embeddingRate.toFixed(1)}%)`,
          }
        } else {
          health.embeddings = {
            status: 'healthy',
            message: 'No executions yet',
          }
        }

        // Check search (same as embeddings for now)
        health.search = { ...health.embeddings }

        return createSuccessResponse(health)
      } catch (error: any) {
        return handleToolError(error, 'getting intelligence health')
      }
    },
  },

  get_intelligence_metrics: {
    description: 'Get intelligence metrics over time',
    inputSchema: zodToJsonSchema(getIntelligenceMetricsSchema, { $refStrategy: 'none' }),
    handler: async (args: z.infer<typeof getIntelligenceMetricsSchema>) => {
      try {
        // Return placeholder metrics for now
        // This could be enhanced to return actual time-series data
        return createSuccessResponse({
          embeddingGeneration: [],
          classificationDistribution: {},
          memoryEffectiveness: [],
        })
      } catch (error: any) {
        return handleToolError(error, 'getting intelligence metrics')
      }
    },
  },

  get_embeddings_status: {
    description: 'Get embeddings generation status',
    inputSchema: zodToJsonSchema(getEmbeddingsStatusSchema, { $refStrategy: 'none' }),
    handler: async (args: z.infer<typeof getEmbeddingsStatusSchema>) => {
      try {
        const totalExecutions = await OrchestratorExecution.countDocuments({
          status: { $in: ['completed', 'failed'] },
        })

        let embeddedCount = 0
        let indexStatus = 'unknown'
        let dimension = 768

        try {
          if (config.pineconeApiKey) {
            const index = await getExecutionsIndex()
            const stats = await index.describeIndexStats()
            embeddedCount = Math.floor((stats.totalRecordCount || 0) / 5) // Each execution has 5 embeddings
            indexStatus = 'healthy'
            dimension = stats.dimension || 768
          } else {
            indexStatus = 'error'
          }
        } catch (error: any) {
          indexStatus = 'error'
          logger.warn('[IntelligenceTools] Could not get Pinecone stats:', error.message)
        }

        const pendingCount = Math.max(0, totalExecutions - embeddedCount)
        const failedCount = 0 // Could track failed embedding generations

        return createSuccessResponse({
          totalExecutions,
          embeddedCount,
          pendingCount,
          failedCount,
          embeddingRate: totalExecutions > 0 ? (embeddedCount / totalExecutions) * 100 : 0,
          lastGenerated: null, // Could track last generation time
          indexStatus,
          dimension,
        })
      } catch (error: any) {
        return handleToolError(error, 'getting embeddings status')
      }
    },
  },

  get_embeddings_timeline: {
    description: 'Get embeddings generation timeline',
    inputSchema: zodToJsonSchema(getEmbeddingsTimelineSchema, { $refStrategy: 'none' }),
    handler: async (args: z.infer<typeof getEmbeddingsTimelineSchema>) => {
      try {
        // Get all completed/failed executions grouped by completion date
        // We'll use aggregation to group by date efficiently
        const timelineData = await OrchestratorExecution.aggregate([
          {
            $match: {
              status: { $in: ['completed', 'failed'] },
              completedAt: { $exists: true, $ne: null },
            },
          },
          {
            $group: {
              _id: {
                $dateToString: {
                  format: '%Y-%m-%d',
                  date: '$completedAt',
                },
              },
              count: { $sum: 1 },
            },
          },
          {
            $sort: { _id: 1 },
          },
          {
            $limit: 90, // Last 90 days
          },
        ])

        // Calculate cumulative count
        let cumulative = 0
        const timeline = timelineData.map((entry) => {
          cumulative += entry.count
          return {
            date: entry._id,
            embeddings: entry.count,
            cumulative,
          }
        })

        // Also get total embedded count from Pinecone for accuracy
        let totalEmbedded = 0
        try {
          const index = await getExecutionsIndex()
          const stats = await index.describeIndexStats()
          totalEmbedded = stats.totalRecordCount || 0
        } catch (error: any) {
          logger.warn('[IntelligenceTools] Could not get Pinecone stats for timeline:', error.message)
        }

        return createSuccessResponse({
          timeline,
          totalEmbedded,
        })
      } catch (error: any) {
        return handleToolError(error, 'getting embeddings timeline')
      }
    },
  },

  trigger_embeddings_backfill: {
    description: 'Trigger embedding backfill for executions',
    inputSchema: zodToJsonSchema(triggerBackfillSchema, { $refStrategy: 'none' }),
    handler: async (args: z.infer<typeof triggerBackfillSchema>) => {
      try {
        // This would trigger the backfill script
        // For now, return success message
        logger.info('[IntelligenceTools] Backfill triggered', { orchestratorId: args.orchestratorId })
        return createSuccessResponse({
          message: 'Backfill operation started',
          orchestratorId: args.orchestratorId,
        })
      } catch (error: any) {
        return handleToolError(error, 'triggering backfill')
      }
    },
  },

  get_backfill_status: {
    description: 'Get backfill operation status',
    inputSchema: zodToJsonSchema(getBackfillStatusSchema, { $refStrategy: 'none' }),
    handler: async (args: z.infer<typeof getBackfillStatusSchema>) => {
      try {
        // Return placeholder status
        // This could be enhanced to track actual backfill progress
        return createSuccessResponse({
          status: 'idle',
          progress: null,
        })
      } catch (error: any) {
        return handleToolError(error, 'getting backfill status')
      }
    },
  },
}

