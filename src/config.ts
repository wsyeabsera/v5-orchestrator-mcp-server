import dotenv from 'dotenv';

dotenv.config();

export const config = {
  mongoUri: process.env.MONGODB_URI || 'mongodb://localhost:27017/mcp-server',
  port: parseInt(process.env.PORT || '5001', 10),
  nodeEnv: process.env.NODE_ENV || 'development',
  aiServerUrl: process.env.AI_SERVER_URL || 'http://localhost:3002/stream',
  agentMcpServerUrl: process.env.AGENT_MCP_SERVER_URL || 'http://localhost:4000/sse',
};

