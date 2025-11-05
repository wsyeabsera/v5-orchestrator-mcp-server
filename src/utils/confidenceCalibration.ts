import { ConfidenceScore, OrchestratorExecution } from '../models/index.js';
import { logger } from './logger.js';

/**
 * Calculate calibration metrics for a confidence score
 */
export async function calculateCalibration(
  confidenceScoreId: string,
  executionId: string
): Promise<{
  actualOutcome: 'success' | 'failure' | 'partial';
  accuracy: number;
  overconfident: boolean;
  underconfident: boolean;
} | null> {
  try {
    const execution = await OrchestratorExecution.findById(executionId);
    if (!execution) {
      logger.warn(`[calculateCalibration] Execution not found: ${executionId}`);
      return null;
    }

    // Determine actual outcome
    let actualOutcome: 'success' | 'failure' | 'partial' = 'failure';
    if (execution.status === 'completed' && execution.executionCode === 'ORCHESTRATION_SUCCESS') {
      actualOutcome = 'success';
    } else if (execution.status === 'completed' && execution.results?.execution) {
      actualOutcome = 'partial';
    }

    // Get confidence score
    const confidenceScore = await ConfidenceScore.findById(confidenceScoreId);
    if (!confidenceScore) {
      logger.warn(`[calculateCalibration] Confidence score not found: ${confidenceScoreId}`);
      return null;
    }

    const reportedConfidence = confidenceScore.scores.overall || 0;

    // Calculate accuracy (how close was confidence to actual outcome)
    // For success: high confidence should be close to 100
    // For failure: high confidence means overconfident
    let accuracy = 0;
    let overconfident = false;
    let underconfident = false;

    if (actualOutcome === 'success') {
      // If succeeded, accuracy is how close confidence was to 100
      accuracy = reportedConfidence;
      if (reportedConfidence < 70) {
        underconfident = true; // Should have been more confident
      }
    } else if (actualOutcome === 'failure') {
      // If failed, accuracy is inverse of confidence
      // High confidence on failure = low accuracy
      accuracy = 100 - reportedConfidence;
      if (reportedConfidence >= 70) {
        overconfident = true; // Was too confident
      }
    } else {
      // Partial success - accuracy is moderate
      accuracy = Math.abs(50 - reportedConfidence);
    }

    return {
      actualOutcome,
      accuracy,
      overconfident,
      underconfident,
    };
  } catch (error: any) {
    logger.error(`[calculateCalibration] Error calculating calibration:`, error);
    return null;
  }
}

/**
 * Update confidence score with calibration data
 */
export async function updateCalibration(
  confidenceScoreId: string,
  executionId: string
): Promise<boolean> {
  try {
    const calibration = await calculateCalibration(confidenceScoreId, executionId);
    if (!calibration) {
      return false;
    }

    await ConfidenceScore.findByIdAndUpdate(confidenceScoreId, {
      calibration,
    });

    return true;
  } catch (error: any) {
    logger.error(`[updateCalibration] Error updating calibration:`, error);
    return false;
  }
}

/**
 * Generate calibration report for an orchestrator
 */
export async function generateCalibrationReport(
  orchestratorId: string,
  startDate?: Date,
  endDate?: Date
): Promise<any> {
  try {
    const filter: any = { orchestratorId };
    
    if (startDate || endDate) {
      filter.reportedAt = {};
      if (startDate) {
        filter.reportedAt.$gte = startDate;
      }
      if (endDate) {
        filter.reportedAt.$lte = endDate;
      }
    }

    const scores = await ConfidenceScore.find({
      ...filter,
      'calibration.actualOutcome': { $exists: true },
    });

    if (scores.length === 0) {
      return {
        message: 'No calibration data available',
        totalScores: 0,
      };
    }

    // Calculate aggregate metrics
    let totalAccuracy = 0;
    let overconfidentCount = 0;
    let underconfidentCount = 0;
    const phaseMetrics: Record<string, any> = {};

    for (const score of scores) {
      if (score.calibration?.accuracy !== undefined) {
        totalAccuracy += score.calibration.accuracy;
      }
      if (score.calibration?.overconfident) {
        overconfidentCount++;
      }
      if (score.calibration?.underconfident) {
        underconfidentCount++;
      }

      // Track by phase
      const phase = score.phase;
      if (!phaseMetrics[phase]) {
        phaseMetrics[phase] = {
          total: 0,
          accuracySum: 0,
          overconfident: 0,
          underconfident: 0,
        };
      }
      phaseMetrics[phase].total++;
      if (score.calibration?.accuracy !== undefined) {
        phaseMetrics[phase].accuracySum += score.calibration.accuracy;
      }
      if (score.calibration?.overconfident) {
        phaseMetrics[phase].overconfident++;
      }
      if (score.calibration?.underconfident) {
        phaseMetrics[phase].underconfident++;
      }
    }

    // Calculate averages
    const averageAccuracy = totalAccuracy / scores.length;
    const overconfidenceRate = (overconfidentCount / scores.length) * 100;
    const underconfidenceRate = (underconfidentCount / scores.length) * 100;

    // Calculate phase averages
    const phaseAverages: Record<string, any> = {};
    for (const [phase, metrics] of Object.entries(phaseMetrics)) {
      phaseAverages[phase] = {
        averageAccuracy: metrics.accuracySum / metrics.total,
        overconfidenceRate: (metrics.overconfident / metrics.total) * 100,
        underconfidenceRate: (metrics.underconfident / metrics.total) * 100,
      };
    }

    return {
      totalScores: scores.length,
      overall: {
        averageAccuracy,
        overconfidenceRate,
        underconfidenceRate,
      },
      byPhase: phaseAverages,
    };
  } catch (error: any) {
    logger.error(`[generateCalibrationReport] Error generating report:`, error);
    throw error;
  }
}

