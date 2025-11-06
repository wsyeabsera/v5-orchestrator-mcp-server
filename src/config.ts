import dotenv from 'dotenv';

dotenv.config();

export const config = {
  mongoUri: process.env.MONGODB_URI || 'mongodb://localhost:27017/mcp-server',
  port: parseInt(process.env.PORT || '5001', 10),
  nodeEnv: process.env.NODE_ENV || 'development',
  aiServerUrl: process.env.AI_SERVER_URL || 'http://localhost:3002/stream',
  agentMcpServerUrl: process.env.AGENT_MCP_SERVER_URL || 'http://localhost:4000/sse',
  pineconeApiKey: process.env.PINECONE_API_KEY || '',
  pineconeExecutionsIndexName: process.env.PINECONE_EXECUTIONS_INDEX_NAME || 'orchestrator-executions-index',
  ollamaUrl: process.env.OLLAMA_URL || 'http://localhost:11434',
  metaPromptingAgentConfigId: process.env.META_PROMPTING_AGENT_CONFIG_ID || '',
};

