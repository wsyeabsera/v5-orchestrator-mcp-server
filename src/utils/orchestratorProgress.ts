/**
 * Helper functions for formatting progressive content chunks for MCP responses
 */

export interface ProgressChunk {
  phase: 'thought' | 'plan' | 'step' | 'summary' | 'complete';
  event: 'started' | 'progress' | 'completed';
  data?: any;
  executionId: string;
  timestamp: string;
}

/**
 * Format a progress update as an MCP content chunk
 */
export function formatProgressChunk(update: ProgressChunk): {
  type: 'text';
  text: string;
} {
  return {
    type: 'text',
    text: JSON.stringify(update),
  };
}

/**
 * Create a progress callback that accumulates chunks for MCP response
 */
export function createProgressAccumulator(): {
  chunks: Array<{ type: 'text'; text: string }>;
  callback: (update: ProgressChunk) => void;
} {
  const chunks: Array<{ type: 'text'; text: string }> = [];

  const callback = (update: ProgressChunk) => {
    chunks.push(formatProgressChunk(update));
  };

  return { chunks, callback };
}

