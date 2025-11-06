#!/usr/bin/env node

/**
 * Script to import all test prompts from JSON files
 * First deletes all existing prompts, then creates new ones
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Read all prompts
const allPromptsFile = path.join(__dirname, 'all-prompts.json');
const prompts = JSON.parse(fs.readFileSync(allPromptsFile, 'utf8'));

console.log(`Loaded ${prompts.length} prompts from all-prompts.json`);
console.log('\nFirst prompt sample:');
console.log(JSON.stringify(prompts[0], null, 2).substring(0, 200) + '...\n');

// Export for use
export { prompts };

