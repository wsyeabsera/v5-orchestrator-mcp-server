# Test Prompts for Waste Management Orchestrator

This directory contains comprehensive test prompts organized by category for testing the waste management orchestrator system.

## File Structure

- `facility-management.json` - Test prompts for facility CRUD operations
- `contract-management.json` - Test prompts for contract management
- `shipment-management.json` - Test prompts for shipment tracking
- `inspection-management.json` - Test prompts for facility inspections
- `contaminant-management.json` - Test prompts for contaminant detection and tracking
- `risk-analysis.json` - Test prompts for AI-powered risk analysis
- `complex-workflows.json` - Test prompts for multi-step workflows
- `query-operations.json` - Test prompts for natural language queries

## Test Prompt Structure

Each test prompt follows this structure:

```json
{
  "query": "The natural language query to test",
  "name": "Short descriptive name",
  "description": "Detailed description of what this test covers",
  "categories": ["category1", "category2"],
  "tags": ["tag1", "tag2"],
  "version": "v1.0",
  "expectedOutcome": {
    "success": true,
    "expectedPhases": ["thought", "plan", "execution", "summary"],
    "maxDuration": 30000,
    "expectedResults": {
      "toolUsed": "create_facility",
      "hasId": true
    }
  },
  "metadata": {
    "difficulty": "easy|medium|hard",
    "priority": "low|medium|high",
    "source": "synthetic",
    "domain": "facility-management",
    "author": "system"
  }
}
```

## Categories

- **facility-management**: Operations on waste management facilities
- **contract-management**: Contract operations between producers and facilities
- **shipment-management**: Shipment tracking and management
- **inspection-management**: Facility inspection operations
- **contaminant-management**: Contaminant detection and risk tracking
- **risk-analysis**: AI-powered risk assessment
- **complex-workflow**: Multi-step operations
- **query**: Natural language query operations
- **crud**: Basic create, read, update, delete operations

## Difficulty Levels

- **easy**: Simple single-step operations (typically < 30 seconds)
- **medium**: Multi-step or complex single operations (30-60 seconds)
- **hard**: Complex workflows or AI-powered operations (60+ seconds)

## Usage

### Importing Test Prompts

You can import these test prompts using the orchestrator management MCP server:

```typescript
// Example: Import a test prompt
await create_test_prompt({
  query: "...",
  categories: ["facility-management"],
  tags: ["create", "facility"],
  // ... other fields
});
```

### Running Tests

Test prompts can be executed using the test execution tools:

```typescript
// Run a single test prompt
await run_test_prompt({
  promptId: "prompt_...",
  orchestratorId: "orchestrator_...",
  timeout: 60000
});
```

## Coverage

These test prompts cover:

1. ✅ All CRUD operations for each entity type
2. ✅ Get operations using real MongoDB IDs
3. ✅ List/Filter operations using real IDs and filters
4. ✅ Update operations using real IDs
5. ✅ Complete queries with all data (no user inputs needed)
6. ✅ Incomplete queries requiring user inputs (with userInputs configured)
7. ✅ Complex multi-step workflows using real IDs
8. ✅ AI-powered risk analysis
9. ✅ Natural language query interpretation
10. ✅ Real data from the actual database

## Key Features

- **Real IDs**: All prompts use actual MongoDB IDs from the database
- **Complete Data**: Many prompts include all required fields in the query
- **User Inputs**: Prompts that need user inputs have `userInputs` arrays configured
- **ID-based Operations**: Get, list, update operations all use real IDs
- **Realistic Scenarios**: Based on actual data patterns in the system

## Statistics

- **Total Test Prompts**: ~50+
- **Categories**: 8
- **With User Inputs**: ~10 prompts
- **Using Real IDs**: ~30 prompts
- **Difficulty Distribution**:
  - Easy: ~20 prompts
  - Medium: ~20 prompts
  - Hard: ~10 prompts

## Maintenance

When adding new test prompts:

1. Add to the appropriate JSON file based on category
2. Follow the existing structure and naming conventions
3. Include appropriate categories and tags
4. Set realistic expected outcomes and durations
5. Update this README if adding new categories

