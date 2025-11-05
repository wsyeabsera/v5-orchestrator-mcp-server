import { logger } from './logger.js';

/**
 * JSON-RPC 2.0 Error Codes
 */
export enum McpErrorCode {
  ParseError = -32700,
  InvalidRequest = -32600,
  MethodNotFound = -32601,
  InvalidParams = -32602,
  InternalError = -32603,
}

/**
 * MCP Request structure
 */
export interface McpRequest {
  jsonrpc: '2.0';
  id: number | string;
  method: string;
  params?: {
    name?: string;
    arguments?: Record<string, any>;
    [key: string]: any;
  };
}

/**
 * MCP Error response structure
 */
export interface McpError {
  code: number;
  message: string;
  data?: any;
}

/**
 * MCP Response structure
 */
export interface McpResponse {
  jsonrpc: '2.0';
  id: number | string | null;
  result?: {
    content?: Array<{
      type: string;
      text?: string;
      [key: string]: any;
    }>;
    tools?: Array<{
      name: string;
      description: string;
      inputSchema: any;
    }>;
    [key: string]: any;
  };
  error?: McpError;
}

/**
 * Options for MCP tool calls
 */
export interface McpCallOptions {
  timeout?: number; // Timeout in milliseconds (default: 30000)
  requestId?: number | string; // Custom request ID
}

/**
 * Result of an MCP tool call
 */
export interface McpToolCallResult {
  success: boolean;
  data?: any;
  error?: {
    code: number;
    message: string;
    data?: any;
  };
  rawResponse?: McpResponse;
}

/**
 * Generate a unique request ID
 */
function generateRequestId(): number {
  return Date.now() + Math.floor(Math.random() * 1000);
}

/**
 * Parse MCP response content
 * Extracts text content from MCP response structure
 */
function parseMcpContent(response: McpResponse): string {
  if (response.result?.content) {
    // Extract text from content array
    const textParts = response.result.content
      .map((item) => item.text || JSON.stringify(item))
      .filter((text) => text && text.trim().length > 0);
    return textParts.join('\n');
  }
  
  // If no content array, try to stringify the entire result
  if (response.result) {
    return JSON.stringify(response.result, null, 2);
  }
  
  return '';
}

/**
 * Call a tool on an MCP server
 * 
 * @param serverUrl - URL of the MCP server (e.g., 'http://localhost:4000/sse')
 * @param toolName - Name of the tool to call
 * @param toolArguments - Arguments to pass to the tool
 * @param options - Optional configuration (timeout, requestId)
 * @returns Promise resolving to the tool call result
 */
export async function callMcpTool(
  serverUrl: string,
  toolName: string,
  toolArguments: Record<string, any> = {},
  options: McpCallOptions = {}
): Promise<McpToolCallResult> {
  const requestId = options.requestId || generateRequestId();
  const timeout = options.timeout || 30000;

  const request: McpRequest = {
    jsonrpc: '2.0',
    id: requestId,
    method: 'tools/call',
    params: {
      name: toolName,
      arguments: toolArguments,
    },
  };

  logger.debug(`[MCP Client] Calling tool "${toolName}" on ${serverUrl}`, {
    requestId,
    toolName,
    arguments: Object.keys(toolArguments),
  });

  try {
    // Create timeout promise
    const timeoutPromise = new Promise<never>((_, reject) => {
      setTimeout(
        () => reject(new Error(`MCP request timed out after ${timeout}ms`)),
        timeout
      );
    });

    // Create fetch promise
    const fetchPromise = fetch(serverUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(request),
    });

    // Race between fetch and timeout
    const response = await Promise.race([fetchPromise, timeoutPromise]);

    if (!response.ok) {
      const errorText = await response.text();
      logger.error(`[MCP Client] HTTP error`, {
        status: response.status,
        statusText: response.statusText,
        error: errorText,
        serverUrl,
        toolName,
      });

      return {
        success: false,
        error: {
          code: McpErrorCode.InternalError,
          message: `HTTP ${response.status}: ${response.statusText}`,
          data: errorText,
        },
      };
    }

    const responseData = (await response.json()) as McpResponse;

    // Validate JSON-RPC format
    if (responseData.jsonrpc !== '2.0') {
      logger.error(`[MCP Client] Invalid JSON-RPC version`, {
        received: responseData.jsonrpc,
        serverUrl,
        toolName,
      });

      return {
        success: false,
        error: {
          code: McpErrorCode.ParseError,
          message: 'Invalid JSON-RPC response format',
        },
        rawResponse: responseData,
      };
    }

    // Check for errors in response
    if (responseData.error) {
      logger.error(`[MCP Client] MCP error`, {
        error: responseData.error,
        serverUrl,
        toolName,
        requestId,
      });

      return {
        success: false,
        error: {
          code: responseData.error.code,
          message: responseData.error.message,
          data: responseData.error.data,
        },
        rawResponse: responseData,
      };
    }

    // Parse content from response
    const content = parseMcpContent(responseData);
    let parsedData: any;

    try {
      parsedData = JSON.parse(content);
    } catch {
      // If not JSON, return as string
      parsedData = content;
    }

    logger.debug(`[MCP Client] Tool call successful`, {
      toolName,
      serverUrl,
      requestId,
      responseLength: content.length,
    });

    return {
      success: true,
      data: parsedData,
      rawResponse: responseData,
    };
  } catch (error: any) {
    // Handle network errors, timeouts, etc.
    logger.error(`[MCP Client] Request failed`, {
      error: error.message,
      serverUrl,
      toolName,
      requestId,
    });

    return {
      success: false,
      error: {
        code: McpErrorCode.InternalError,
        message: error.message || 'Unknown error occurred',
        data: error.stack,
      },
    };
  }
}

/**
 * List all available tools on an MCP server
 * 
 * @param serverUrl - URL of the MCP server
 * @param options - Optional configuration (timeout)
 * @returns Promise resolving to array of available tools
 */
export async function listMcpTools(
  serverUrl: string,
  options: McpCallOptions = {}
): Promise<McpToolCallResult> {
  const requestId = options.requestId || generateRequestId();
  const timeout = options.timeout || 30000;

  const request: McpRequest = {
    jsonrpc: '2.0',
    id: requestId,
    method: 'tools/list',
  };

  logger.debug(`[MCP Client] Listing tools from ${serverUrl}`, { requestId });

  try {
    const timeoutPromise = new Promise<never>((_, reject) => {
      setTimeout(
        () => reject(new Error(`MCP request timed out after ${timeout}ms`)),
        timeout
      );
    });

    const fetchPromise = fetch(serverUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(request),
    });

    const response = await Promise.race([fetchPromise, timeoutPromise]);

    if (!response.ok) {
      const errorText = await response.text();
      logger.error(`[MCP Client] HTTP error listing tools`, {
        status: response.status,
        error: errorText,
        serverUrl,
      });

      return {
        success: false,
        error: {
          code: McpErrorCode.InternalError,
          message: `HTTP ${response.status}: ${response.statusText}`,
          data: errorText,
        },
      };
    }

    const responseData = (await response.json()) as McpResponse;

    if (responseData.jsonrpc !== '2.0') {
      return {
        success: false,
        error: {
          code: McpErrorCode.ParseError,
          message: 'Invalid JSON-RPC response format',
        },
        rawResponse: responseData,
      };
    }

    if (responseData.error) {
      logger.error(`[MCP Client] Error listing tools`, {
        error: responseData.error,
        serverUrl,
      });

      return {
        success: false,
        error: {
          code: responseData.error.code,
          message: responseData.error.message,
          data: responseData.error.data,
        },
        rawResponse: responseData,
      };
    }

    const tools = responseData.result?.tools || [];

    logger.debug(`[MCP Client] Found ${tools.length} tools`, {
      serverUrl,
      toolCount: tools.length,
    });

    return {
      success: true,
      data: tools,
      rawResponse: responseData,
    };
  } catch (error: any) {
    logger.error(`[MCP Client] Failed to list tools`, {
      error: error.message,
      serverUrl,
    });

    return {
      success: false,
      error: {
        code: McpErrorCode.InternalError,
        message: error.message || 'Unknown error occurred',
        data: error.stack,
      },
    };
  }
}

/**
 * Initialize connection with an MCP server
 * Performs handshake and returns server capabilities
 * 
 * @param serverUrl - URL of the MCP server
 * @param options - Optional configuration (timeout)
 * @returns Promise resolving to server info and capabilities
 */
export async function initializeMcp(
  serverUrl: string,
  options: McpCallOptions = {}
): Promise<McpToolCallResult> {
  const requestId = options.requestId || generateRequestId();
  const timeout = options.timeout || 30000;

  const request: McpRequest = {
    jsonrpc: '2.0',
    id: requestId,
    method: 'initialize',
    params: {},
  };

  logger.debug(`[MCP Client] Initializing connection to ${serverUrl}`, { requestId });

  try {
    const timeoutPromise = new Promise<never>((_, reject) => {
      setTimeout(
        () => reject(new Error(`MCP request timed out after ${timeout}ms`)),
        timeout
      );
    });

    const fetchPromise = fetch(serverUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(request),
    });

    const response = await Promise.race([fetchPromise, timeoutPromise]);

    if (!response.ok) {
      const errorText = await response.text();
      logger.error(`[MCP Client] HTTP error initializing`, {
        status: response.status,
        error: errorText,
        serverUrl,
      });

      return {
        success: false,
        error: {
          code: McpErrorCode.InternalError,
          message: `HTTP ${response.status}: ${response.statusText}`,
          data: errorText,
        },
      };
    }

    const responseData = (await response.json()) as McpResponse;

    if (responseData.jsonrpc !== '2.0') {
      return {
        success: false,
        error: {
          code: McpErrorCode.ParseError,
          message: 'Invalid JSON-RPC response format',
        },
        rawResponse: responseData,
      };
    }

    if (responseData.error) {
      logger.error(`[MCP Client] Error initializing`, {
        error: responseData.error,
        serverUrl,
      });

      return {
        success: false,
        error: {
          code: responseData.error.code,
          message: responseData.error.message,
          data: responseData.error.data,
        },
        rawResponse: responseData,
      };
    }

    logger.debug(`[MCP Client] Initialization successful`, {
      serverUrl,
      serverInfo: responseData.result?.serverInfo,
    });

    return {
      success: true,
      data: responseData.result,
      rawResponse: responseData,
    };
  } catch (error: any) {
    logger.error(`[MCP Client] Failed to initialize`, {
      error: error.message,
      serverUrl,
    });

    return {
      success: false,
      error: {
        code: McpErrorCode.InternalError,
        message: error.message || 'Unknown error occurred',
        data: error.stack,
      },
    };
  }
}

