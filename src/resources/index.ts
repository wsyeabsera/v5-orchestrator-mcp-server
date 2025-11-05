import { Orchestrator } from '../models/index.js';

// Define available static resources
export const resources = {
  'orchestrator://list': {
    uri: 'orchestrator://list',
    name: 'All Orchestrators',
    description: 'List of all orchestrators',
    mimeType: 'application/json'
  },
  
  'stats://overview': {
    uri: 'stats://overview',
    name: 'System Overview Statistics',
    description: 'Overall statistics for orchestrators',
    mimeType: 'application/json'
  }
};

// Handler to read resource content
export async function readResource(uri: string) {
  // Static resource: All orchestrators
  if (uri === 'orchestrator://list') {
    const orchestrators = await Orchestrator.find().select('name description status createdAt').lean();
    return {
      contents: [
        {
          uri,
          mimeType: 'application/json',
          text: JSON.stringify({
            total: orchestrators.length,
            orchestrators: orchestrators
          }, null, 2)
        }
      ]
    };
  }

  // Static resource: System statistics
  if (uri === 'stats://overview') {
    const orchestratorCount = await Orchestrator.countDocuments();

    const stats = {
      overview: {
        orchestrators: orchestratorCount
      },
      timestamp: new Date().toISOString()
    };

    return {
      contents: [
        {
          uri,
          mimeType: 'application/json',
          text: JSON.stringify(stats, null, 2)
        }
      ]
    };
  }

  // Dynamic resource: Individual orchestrator by ID
  const orchestratorMatch = uri.match(/^orchestrator:\/\/([a-f0-9]{24})$/);
  if (orchestratorMatch) {
    const orchestratorId = orchestratorMatch[1];
    const orchestrator = await Orchestrator.findById(orchestratorId).lean();
    
    if (!orchestrator) {
      throw new Error('Orchestrator not found');
    }

    return {
      contents: [
        {
          uri,
          mimeType: 'application/json',
          text: JSON.stringify(orchestrator, null, 2)
        }
      ]
    };
  }

  // Unknown resource
  throw new Error(`Unknown resource URI: ${uri}`);
}

// Handler to list all available resources
export async function listResources() {
  // Start with static resources
  const staticResources = Object.values(resources);

  // Add dynamic orchestrator resources
  const orchestrators = await Orchestrator.find().select('_id name').lean();
  const orchestratorResources = orchestrators.map(orchestrator => ({
    uri: `orchestrator://${orchestrator._id}`,
    name: `Orchestrator: ${orchestrator.name}`,
    description: `Complete data for orchestrator ${orchestrator.name}`,
    mimeType: 'application/json'
  }));

  return {
    resources: [...staticResources, ...orchestratorResources]
  };
}
