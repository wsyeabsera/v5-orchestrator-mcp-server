import { PerformanceMetrics } from '../models/index.js';
import { logger } from './logger.js';

/**
 * Analyze performance trends over time
 */
export async function analyzeTrends(
  orchestratorId?: string,
  agentConfigId?: string,
  metricType?: 'successRate' | 'latency' | 'confidence' | 'quality' | 'cost',
  startDate?: Date,
  endDate?: Date
): Promise<any> {
  try {
    const filter: any = {};

    if (orchestratorId) {
      filter.orchestratorId = orchestratorId;
    }
    if (agentConfigId) {
      filter.agentConfigId = agentConfigId;
    }
    if (startDate || endDate) {
      filter.timestamp = {};
      if (startDate) {
        filter.timestamp.$gte = startDate;
      }
      if (endDate) {
        filter.timestamp.$lte = endDate;
      }
    }

    const metrics = await PerformanceMetrics.find(filter).sort({ timestamp: 1 });

    if (metrics.length === 0) {
      return {
        message: 'No metrics found for analysis',
        trend: 'no_data',
      };
    }

    // Group by time periods (daily)
    const dailyMetrics: Record<string, any[]> = {};
    
    for (const metric of metrics) {
      const dateKey = metric.timestamp.toISOString().split('T')[0];
      if (!dailyMetrics[dateKey]) {
        dailyMetrics[dateKey] = [];
      }
      dailyMetrics[dateKey].push(metric);
    }

    // Calculate trends for each metric type
    const trends: any = {
      successRate: [],
      latency: [],
      confidence: [],
      quality: [],
      cost: [],
    };

    for (const [date, dayMetrics] of Object.entries(dailyMetrics)) {
      let successCount = 0;
      let totalLatency = 0;
      let totalConfidence = 0;
      let confidenceCount = 0;
      let totalQuality = 0;
      let qualityCount = 0;
      let totalCost = 0;
      let costCount = 0;

      for (const metric of dayMetrics) {
        if (metric.execution.status === 'success') {
          successCount++;
        }
        totalLatency += metric.execution.latency.total;
        if (metric.confidence.overall) {
          totalConfidence += metric.confidence.overall;
          confidenceCount++;
        }
        if (metric.quality.outputCompleteness) {
          totalQuality += metric.quality.outputCompleteness;
          qualityCount++;
        }
        if (metric.resources.cost) {
          totalCost += metric.resources.cost;
          costCount++;
        }
      }

      trends.successRate.push({
        date,
        value: (successCount / dayMetrics.length) * 100,
      });
      trends.latency.push({
        date,
        value: totalLatency / dayMetrics.length,
      });
      if (confidenceCount > 0) {
        trends.confidence.push({
          date,
          value: totalConfidence / confidenceCount,
        });
      }
      if (qualityCount > 0) {
        trends.quality.push({
          date,
          value: totalQuality / qualityCount,
        });
      }
      if (costCount > 0) {
        trends.cost.push({
          date,
          value: totalCost / costCount,
        });
      }
    }

    // Determine overall trend direction
    let overallTrend: 'improving' | 'declining' | 'stable' = 'stable';
    
    if (metricType) {
      const selectedTrend = trends[metricType];
      if (selectedTrend.length >= 2) {
        const first = selectedTrend[0].value;
        const last = selectedTrend[selectedTrend.length - 1].value;
        
        if (metricType === 'latency' || metricType === 'cost') {
          // Lower is better
          if (last < first * 0.95) {
            overallTrend = 'improving';
          } else if (last > first * 1.05) {
            overallTrend = 'declining';
          }
        } else {
          // Higher is better
          if (last > first * 1.05) {
            overallTrend = 'improving';
          } else if (last < first * 0.95) {
            overallTrend = 'declining';
          }
        }
      }
    }

    return {
      trend: overallTrend,
      metricType: metricType || 'all',
      dataPoints: metrics.length,
      trends,
    };
  } catch (error: any) {
    logger.error(`[analyzeTrends] Error analyzing trends:`, error);
    throw error;
  }
}

/**
 * Generate comprehensive performance report
 */
export async function generatePerformanceReport(
  orchestratorId?: string,
  format: 'summary' | 'detailed' = 'summary',
  startDate?: Date,
  endDate?: Date
): Promise<any> {
  try {
    const filter: any = {};

    if (orchestratorId) {
      filter.orchestratorId = orchestratorId;
    }
    if (startDate || endDate) {
      filter.timestamp = {};
      if (startDate) {
        filter.timestamp.$gte = startDate;
      }
      if (endDate) {
        filter.timestamp.$lte = endDate;
      }
    }

    const metrics = await PerformanceMetrics.find(filter).sort({ timestamp: -1 });

    if (metrics.length === 0) {
      return {
        message: 'No metrics found',
        totalExecutions: 0,
      };
    }

    // Calculate aggregate metrics
    let successCount = 0;
    let failureCount = 0;
    let timeoutCount = 0;
    let errorCount = 0;
    let totalLatency = 0;
    let latencyArray: number[] = [];
    let totalConfidence = 0;
    let confidenceCount = 0;
    let totalQuality = 0;
    let qualityCount = 0;
    let totalTokens = 0;
    let tokenCount = 0;
    let totalCost = 0;
    let costCount = 0;
    let totalApiCalls = 0;
    let apiCallCount = 0;

    const phaseLatencies: Record<string, number[]> = {
      thought: [],
      plan: [],
      execution: [],
      summary: [],
    };

    for (const metric of metrics) {
      // Status counts
      if (metric.execution.status === 'success') {
        successCount++;
      } else if (metric.execution.status === 'failure') {
        failureCount++;
      } else if (metric.execution.status === 'timeout') {
        timeoutCount++;
      } else if (metric.execution.status === 'error') {
        errorCount++;
      }

      // Latency
      totalLatency += metric.execution.latency.total;
      latencyArray.push(metric.execution.latency.total);

      if (metric.execution.latency.thought) {
        phaseLatencies.thought.push(metric.execution.latency.thought);
      }
      if (metric.execution.latency.plan) {
        phaseLatencies.plan.push(metric.execution.latency.plan);
      }
      if (metric.execution.latency.execution) {
        phaseLatencies.execution.push(metric.execution.latency.execution);
      }
      if (metric.execution.latency.summary) {
        phaseLatencies.summary.push(metric.execution.latency.summary);
      }

      // Confidence
      if (metric.confidence.overall) {
        totalConfidence += metric.confidence.overall;
        confidenceCount++;
      }

      // Quality
      if (metric.quality.outputCompleteness) {
        totalQuality += metric.quality.outputCompleteness;
        qualityCount++;
      }

      // Resources
      if (metric.resources.tokenUsage?.total) {
        totalTokens += metric.resources.tokenUsage.total;
        tokenCount++;
      }
      if (metric.resources.cost) {
        totalCost += metric.resources.cost;
        costCount++;
      }
      if (metric.resources.apiCalls) {
        totalApiCalls += metric.resources.apiCalls;
        apiCallCount++;
      }
    }

    // Calculate percentiles
    const calculatePercentile = (arr: number[], percentile: number): number => {
      const sorted = [...arr].sort((a, b) => a - b);
      const index = Math.ceil((sorted.length * percentile) / 100) - 1;
      return sorted[Math.max(0, index)];
    };

    const report: any = {
      totalExecutions: metrics.length,
      dateRange: {
        start: startDate || metrics[metrics.length - 1].timestamp,
        end: endDate || metrics[0].timestamp,
      },
      success: {
        rate: (successCount / metrics.length) * 100,
        count: successCount,
      },
      failures: {
        total: failureCount + timeoutCount + errorCount,
        breakdown: {
          failures: failureCount,
          timeouts: timeoutCount,
          errors: errorCount,
        },
      },
      latency: {
        average: totalLatency / metrics.length,
        p50: calculatePercentile(latencyArray, 50),
        p95: calculatePercentile(latencyArray, 95),
        p99: calculatePercentile(latencyArray, 99),
        min: Math.min(...latencyArray),
        max: Math.max(...latencyArray),
      },
    };

    if (confidenceCount > 0) {
      report.confidence = {
        average: totalConfidence / confidenceCount,
      };
    }

    if (qualityCount > 0) {
      report.quality = {
        average: totalQuality / qualityCount,
      };
    }

    if (format === 'detailed') {
      // Phase latencies
      report.phaseLatencies = {};
      for (const [phase, latencies] of Object.entries(phaseLatencies)) {
        if (latencies.length > 0) {
          report.phaseLatencies[phase] = {
            average: latencies.reduce((a, b) => a + b, 0) / latencies.length,
            p50: calculatePercentile(latencies, 50),
            p95: calculatePercentile(latencies, 95),
            p99: calculatePercentile(latencies, 99),
          };
        }
      }

      // Resources
      if (tokenCount > 0) {
        report.resources = {
          tokens: {
            average: totalTokens / tokenCount,
            total: totalTokens,
          },
        };
      }
      if (costCount > 0) {
        if (!report.resources) report.resources = {};
        report.resources.cost = {
          average: totalCost / costCount,
          total: totalCost,
        };
      }
      if (apiCallCount > 0) {
        if (!report.resources) report.resources = {};
        report.resources.apiCalls = {
          average: totalApiCalls / apiCallCount,
          total: totalApiCalls,
        };
      }
    }

    return report;
  } catch (error: any) {
    logger.error(`[generatePerformanceReport] Error generating report:`, error);
    throw error;
  }
}

/**
 * Detect performance anomalies
 */
export async function detectAnomalies(
  orchestratorId: string,
  threshold: number = 2.0 // Standard deviations
): Promise<any> {
  try {
    // Get recent metrics
    const recentDate = new Date();
    recentDate.setDate(recentDate.getDate() - 7);
    
    const metrics = await PerformanceMetrics.find({
      orchestratorId,
      timestamp: { $gte: recentDate },
    });

    if (metrics.length < 10) {
      return {
        message: 'Insufficient data for anomaly detection',
        anomalies: [],
      };
    }

    // Calculate statistics
    const latencies = metrics.map(m => m.execution.latency.total);
    const mean = latencies.reduce((a, b) => a + b, 0) / latencies.length;
    const variance = latencies.reduce((sum, val) => sum + Math.pow(val - mean, 2), 0) / latencies.length;
    const stdDev = Math.sqrt(variance);

    // Find anomalies
    const anomalies: any[] = [];
    
    for (const metric of metrics) {
      const latency = metric.execution.latency.total;
      const zScore = Math.abs((latency - mean) / stdDev);
      
      if (zScore > threshold) {
        anomalies.push({
          executionId: metric.executionId,
          timestamp: metric.timestamp,
          latency,
          zScore,
          deviation: latency - mean,
        });
      }
    }

    return {
      totalMetrics: metrics.length,
      anomalies: anomalies.length,
      threshold,
      anomaliesList: anomalies.sort((a, b) => b.zScore - a.zScore),
    };
  } catch (error: any) {
    logger.error(`[detectAnomalies] Error detecting anomalies:`, error);
    throw error;
  }
}

