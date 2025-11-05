import { z } from 'zod';
import { zodToJsonSchema } from 'zod-to-json-schema';
import { callMcpTool, listMcpTools } from '../utils/mcpClient.js';
import { config } from '../config.js';
import {
  createSuccessResponse,
  createErrorResponse,
  handleToolError,
} from '../utils/toolHelpers.js';
import { logger } from '../utils/logger.js';

// Define schemas
const testMcpToolSchema = z.object({
  toolName: z.string().describe('Name of the tool to call on the agent MCP server'),
  arguments: z.record(z.any()).optional().describe('Arguments to pass to the tool (dynamic object)'),
  serverUrl: z.string().optional().describe('Optional MCP server URL (defaults to agent server)'),
});

const listAgentToolsSchema = z.object({
  serverUrl: z.string().optional().describe('Optional MCP server URL (defaults to agent server)'),
});

export const testTools = {
  test_mcp_tool: {
    description: 'Test calling a tool on the agent MCP server using the MCP client',
    inputSchema: zodToJsonSchema(testMcpToolSchema, { $refStrategy: 'none' }),
    handler: async (args: z.infer<typeof testMcpToolSchema>) => {
      try {
        const validatedArgs = testMcpToolSchema.parse(args);
        const serverUrl = validatedArgs.serverUrl || config.agentMcpServerUrl;
        const toolArguments = validatedArgs.arguments || {};

        logger.info(`[test_mcp_tool] Testing tool "${validatedArgs.toolName}" on ${serverUrl}`, {
          toolName: validatedArgs.toolName,
          arguments: Object.keys(toolArguments),
        });

        const result = await callMcpTool(
          serverUrl,
          validatedArgs.toolName,
          toolArguments
        );

        if (!result.success) {
          logger.error(`[test_mcp_tool] Tool call failed`, {
            toolName: validatedArgs.toolName,
            error: result.error,
          });

          return createErrorResponse(
            `Tool call failed: ${result.error?.message || 'Unknown error'}`,
            true
          );
        }

        logger.info(`[test_mcp_tool] Tool call successful`, {
          toolName: validatedArgs.toolName,
          hasData: !!result.data,
        });

        return createSuccessResponse({
          toolName: validatedArgs.toolName,
          serverUrl,
          success: true,
          result: result.data,
          rawResponse: result.rawResponse,
        });
      } catch (error: any) {
        return handleToolError(error, 'testing MCP tool');
      }
    },
  },

  list_agent_tools: {
    description: 'List all available tools on the agent MCP server',
    inputSchema: zodToJsonSchema(listAgentToolsSchema, { $refStrategy: 'none' }),
    handler: async (args: z.infer<typeof listAgentToolsSchema>) => {
      try {
        const validatedArgs = listAgentToolsSchema.parse(args);
        const serverUrl = validatedArgs.serverUrl || config.agentMcpServerUrl;

        logger.info(`[list_agent_tools] Listing tools from ${serverUrl}`);

        const result = await listMcpTools(serverUrl);

        if (!result.success) {
          logger.error(`[list_agent_tools] Failed to list tools`, {
            error: result.error,
          });

          return createErrorResponse(
            `Failed to list tools: ${result.error?.message || 'Unknown error'}`,
            true
          );
        }

        const tools = Array.isArray(result.data) ? result.data : [];
        
        logger.info(`[list_agent_tools] Found ${tools.length} tools`);

        return createSuccessResponse({
          serverUrl,
          toolCount: tools.length,
          tools: tools.map((tool: any) => ({
            name: tool.name,
            description: tool.description,
            inputSchema: tool.inputSchema,
          })),
        });
      } catch (error: any) {
        return handleToolError(error, 'listing agent tools');
      }
    },
  },
};

