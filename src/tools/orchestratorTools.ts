import { z } from 'zod';
import { zodToJsonSchema } from 'zod-to-json-schema';
import { Orchestrator } from '../models/index.js';

// Define schemas
const createOrchestratorSchema = z.object({
  name: z.string().describe('Orchestrator name'),
  description: z.string().optional().describe('Orchestrator description'),
  status: z.string().optional().describe('Orchestrator status'),
  config: z.record(z.any()).optional().describe('Orchestrator configuration object'),
});

const getOrchestratorSchema = z.object({
  id: z.string().describe('Orchestrator ID'),
});

const listOrchestratorsSchema = z.object({
  name: z.string().optional().describe('Filter by name (partial match)'),
  status: z.string().optional().describe('Filter by status'),
});

const updateOrchestratorSchema = z.object({
  id: z.string().describe('Orchestrator ID'),
  name: z.string().optional().describe('Orchestrator name'),
  description: z.string().optional().describe('Orchestrator description'),
  status: z.string().optional().describe('Orchestrator status'),
  config: z.record(z.any()).optional().describe('Orchestrator configuration object'),
});

const deleteOrchestratorSchema = z.object({
  id: z.string().describe('Orchestrator ID'),
});

export const orchestratorTools = {
  create_orchestrator: {
    description: 'Create a new orchestrator',
    inputSchema: zodToJsonSchema(createOrchestratorSchema, { $refStrategy: 'none' }),
    handler: async (args: z.infer<typeof createOrchestratorSchema>) => {
      try {
        const validatedArgs = createOrchestratorSchema.parse(args);
        const orchestrator = await Orchestrator.create(validatedArgs);
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(orchestrator, null, 2),
            },
          ],
        };
      } catch (error: any) {
        return {
          content: [
            {
              type: 'text',
              text: `Error creating orchestrator: ${error.message}`,
            },
          ],
          isError: true,
        };
      }
    },
  },

  get_orchestrator: {
    description: 'Get an orchestrator by ID',
    inputSchema: zodToJsonSchema(getOrchestratorSchema, { $refStrategy: 'none' }),
    handler: async (args: z.infer<typeof getOrchestratorSchema>) => {
      const validatedArgs = getOrchestratorSchema.parse(args);
      try {
        const orchestrator = await Orchestrator.findById(validatedArgs.id);
        if (!orchestrator) {
          return {
            content: [
              {
                type: 'text',
                text: 'Orchestrator not found',
              },
            ],
            isError: true,
          };
        }
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(orchestrator, null, 2),
            },
          ],
        };
      } catch (error: any) {
        return {
          content: [
            {
              type: 'text',
              text: `Error getting orchestrator: ${error.message}`,
            },
          ],
          isError: true,
        };
      }
    },
  },

  list_orchestrators: {
    description: 'List all orchestrators with optional filters',
    inputSchema: zodToJsonSchema(listOrchestratorsSchema, { $refStrategy: 'none' }),
    handler: async (args: z.infer<typeof listOrchestratorsSchema>) => {
      const validatedArgs = listOrchestratorsSchema.parse(args);
      try {
        const filter: any = {};
        if (validatedArgs.name) filter.name = { $regex: validatedArgs.name, $options: 'i' };
        if (validatedArgs.status) filter.status = validatedArgs.status;

        const orchestrators = await Orchestrator.find(filter);
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(orchestrators, null, 2),
            },
          ],
        };
      } catch (error: any) {
        return {
          content: [
            {
              type: 'text',
              text: `Error listing orchestrators: ${error.message}`,
            },
          ],
          isError: true,
        };
      }
    },
  },

  update_orchestrator: {
    description: 'Update an orchestrator by ID',
    inputSchema: zodToJsonSchema(updateOrchestratorSchema, { $refStrategy: 'none' }),
    handler: async (args: z.infer<typeof updateOrchestratorSchema>) => {
      const validatedArgs = updateOrchestratorSchema.parse(args);
      try {
        const updateData: any = {};
        if (validatedArgs.name !== undefined) updateData.name = validatedArgs.name;
        if (validatedArgs.description !== undefined) updateData.description = validatedArgs.description;
        if (validatedArgs.status !== undefined) updateData.status = validatedArgs.status;
        if (validatedArgs.config !== undefined) updateData.config = validatedArgs.config;

        const orchestrator = await Orchestrator.findByIdAndUpdate(validatedArgs.id, updateData, { new: true });
        if (!orchestrator) {
          return {
            content: [
              {
                type: 'text',
                text: 'Orchestrator not found',
              },
            ],
            isError: true,
          };
        }
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(orchestrator, null, 2),
            },
          ],
        };
      } catch (error: any) {
        return {
          content: [
            {
              type: 'text',
              text: `Error updating orchestrator: ${error.message}`,
            },
          ],
          isError: true,
        };
      }
    },
  },

  delete_orchestrator: {
    description: 'Delete an orchestrator by ID',
    inputSchema: zodToJsonSchema(deleteOrchestratorSchema, { $refStrategy: 'none' }),
    handler: async (args: z.infer<typeof deleteOrchestratorSchema>) => {
      const validatedArgs = deleteOrchestratorSchema.parse(args);
      try {
        const orchestrator = await Orchestrator.findByIdAndDelete(validatedArgs.id);
        if (!orchestrator) {
          return {
            content: [
              {
                type: 'text',
                text: 'Orchestrator not found',
              },
            ],
            isError: true,
          };
        }
        return {
          content: [
            {
              type: 'text',
              text: `Orchestrator deleted successfully: ${orchestrator.name}`,
            },
          ],
        };
      } catch (error: any) {
        return {
          content: [
            {
              type: 'text',
              text: `Error deleting orchestrator: ${error.message}`,
            },
          ],
          isError: true,
        };
      }
    },
  },
};

