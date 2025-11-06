#!/usr/bin/env node

/**
 * Script to clear all existing test prompts and import new ones from JSON files
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Read all JSON files
const files = [
  'facility-management.json',
  'contract-management.json',
  'shipment-management.json',
  'inspection-management.json',
  'contaminant-management.json',
  'risk-analysis.json',
  'complex-workflows.json',
  'query-operations.json'
];

const promptsDir = __dirname;
let allPrompts = [];

// Load all prompts from JSON files
files.forEach(file => {
  const filePath = path.join(promptsDir, file);
  if (fs.existsSync(filePath)) {
    const data = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    allPrompts = allPrompts.concat(data);
    console.log(`Loaded ${data.length} prompts from ${file}`);
  }
});

console.log(`\nTotal prompts to import: ${allPrompts.length}\n`);

// Export for use in other scripts
export { allPrompts, files };

