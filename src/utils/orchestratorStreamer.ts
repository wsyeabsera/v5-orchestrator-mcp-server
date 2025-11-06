/**
 * SSE Event Types for Orchestrator Streaming
 */
export enum OrchestratorEventType {
  THOUGHT = 'thought',
  PLAN = 'plan',
  STEP = 'step',
  USER_INPUT_REQUIRED = 'user_input_required',
  SUMMARY = 'summary',
  ERROR = 'error',
  COMPLETE = 'complete',
  // Test execution event types
  TEST_STARTED = 'test_started',
  TEST_PHASE = 'test_phase',
  TEST_USER_INPUT_REQUIRED = 'test_user_input_required',
  TEST_COMPLETE = 'test_complete',
}

/**
 * Format SSE event for streaming
 */
export function formatSSEEvent(event: string, data: any): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

/**
 * Send SSE event to response stream
 */
export function sendSSEEvent(
  res: any,
  eventType: OrchestratorEventType,
  data: any
): void {
  const event = formatSSEEvent(eventType, data);
  res.write(event);
}

/**
 * Send SSE error event
 */
export function sendSSEError(res: any, error: any, executionId?: string): void {
  sendSSEEvent(res, OrchestratorEventType.ERROR, {
    error: error.message || String(error),
    executionId,
    timestamp: new Date().toISOString(),
  });
}

/**
 * Send SSE complete event
 */
export function sendSSEComplete(
  res: any,
  executionId: string,
  executionCode: string,
  executionMessage: string,
  results: any
): void {
  sendSSEEvent(res, OrchestratorEventType.COMPLETE, {
    executionId,
    executionCode,
    executionMessage,
    results,
    timestamp: new Date().toISOString(),
  });
}

/**
 * Setup SSE response headers
 */
export function setupSSEHeaders(res: any): void {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no'); // Disable buffering in nginx
}

