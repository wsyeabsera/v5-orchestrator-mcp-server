import { z } from 'zod';
import { ZodSchema, ZodObject, ZodError } from 'zod';
import { logger } from './logger.js';

/**
 * Extract all required parameter names from a Zod schema
 */
export function getRequiredParameters(schema: ZodSchema): string[] {
  const requiredParams: string[] = [];

  if (schema instanceof ZodObject) {
    const shape = schema.shape;
    for (const [key, value] of Object.entries(shape)) {
      // Check if the field is optional
      // In Zod, optional fields are wrapped in .optional()
      // We need to check the _def to see if it's optional
      const fieldSchema = value as any;
      
      // Check if it's optional by looking at the definition
      const isOptional = fieldSchema._def?.typeName === 'ZodOptional' || 
                        fieldSchema._def?.typeName === 'ZodDefault' ||
                        fieldSchema.isOptional?.() === true;
      
      if (!isOptional) {
        requiredParams.push(key);
      }
    }
  }

  return requiredParams;
}

/**
 * Identify missing required parameters by comparing provided params with schema
 */
export function identifyMissingParameters(
  schema: ZodSchema,
  providedParams: Record<string, any>
): string[] {
  const requiredParams = getRequiredParameters(schema);
  const missingParams: string[] = [];

  for (const param of requiredParams) {
    // Check if parameter is missing or undefined/null
    if (!(param in providedParams) || 
        providedParams[param] === undefined || 
        providedParams[param] === null ||
        providedParams[param] === '') {
      missingParams.push(param);
    }
  }

  return missingParams;
}

/**
 * Validate parameters against a Zod schema and return detailed validation results
 */
export function validateParameters(
  schema: ZodSchema,
  params: Record<string, any>
): {
  isValid: boolean;
  missingParams: string[];
  invalidParams: Array<{ param: string; error: string }>;
  validParams: string[];
} {
  const requiredParams = getRequiredParameters(schema);
  const missingParams: string[] = [];
  const invalidParams: Array<{ param: string; error: string }> = [];
  const validParams: string[] = [];

  // First, identify missing required parameters
  for (const param of requiredParams) {
    if (!(param in params) || params[param] === undefined || params[param] === null || params[param] === '') {
      missingParams.push(param);
    }
  }

  // Then, validate provided parameters
  try {
    schema.parse(params);
    // If parsing succeeds, all provided params are valid
    for (const key in params) {
      if (params[key] !== undefined && params[key] !== null && params[key] !== '') {
        validParams.push(key);
      }
    }
  } catch (error) {
    if (error instanceof ZodError) {
      // Extract validation errors
      for (const issue of error.errors) {
        const paramPath = issue.path.join('.');
        // Only report errors for parameters that were provided (not missing)
        if (paramPath in params || issue.path.length > 0) {
          invalidParams.push({
            param: paramPath,
            error: issue.message,
          });
        }
      }
    }
  }

  return {
    isValid: missingParams.length === 0 && invalidParams.length === 0,
    missingParams,
    invalidParams,
    validParams,
  };
}

/**
 * Categorize missing parameters by how they can be resolved
 */
export function categorizeMissingParameters(
  missingParams: string[],
  schema: ZodSchema,
  context?: Record<string, any>
): {
  resolvable: string[]; // Can be resolved from context (e.g., facilityId from shortCode)
  mustAskUser: string[]; // Must be asked to user (e.g., wasteItemDetected, material)
  canInfer: string[]; // Can be inferred (e.g., detection_time = now, shipment_id = recent)
} {
  const resolvable: string[] = [];
  const mustAskUser: string[] = [];
  const canInfer: string[] = [];

  // Common patterns for parameter resolution
  const resolvablePatterns: Record<string, string[]> = {
    facilityId: ['facilityCode', 'shortCode', 'facilityName'],
    shipment_id: ['shipmentId', 'license_plate', 'contractId'],
    contractId: ['contract_reference_id', 'contractReference'],
  };

  const inferrablePatterns: string[] = [
    'detection_time',
    'entry_timestamp',
    'exit_timestamp',
    'createdAt',
    'updatedAt',
  ];

  for (const param of missingParams) {
    // Check if it can be resolved from context
    let canResolve = false;
    if (context) {
      const patterns = resolvablePatterns[param] || [];
      for (const pattern of patterns) {
        if (context[pattern]) {
          canResolve = true;
          break;
        }
      }
    }

    // Check if it can be inferred
    const canInferParam = inferrablePatterns.includes(param);

    if (canResolve) {
      resolvable.push(param);
    } else if (canInferParam) {
      canInfer.push(param);
    } else {
      mustAskUser.push(param);
    }
  }

  return { resolvable, mustAskUser, canInfer };
}

/**
 * Get comprehensive parameter validation report for a tool
 */
export function getParameterValidationReport(
  toolName: string,
  toolSchema: ZodSchema,
  providedParams: Record<string, any>,
  context?: Record<string, any>
): {
  toolName: string;
  requiredParams: string[];
  providedParams: string[];
  missingParams: string[];
  categorization: {
    resolvable: string[];
    mustAskUser: string[];
    canInfer: string[];
  };
  validation: {
    isValid: boolean;
    invalidParams: Array<{ param: string; error: string }>;
  };
  confidence: number; // 0-100, only 95+ when all params are valid
} {
  const requiredParams = getRequiredParameters(toolSchema);
  const providedParamsList = Object.keys(providedParams).filter(
    key => providedParams[key] !== undefined && providedParams[key] !== null && providedParams[key] !== ''
  );
  const missingParams = identifyMissingParameters(toolSchema, providedParams);
  const categorization = categorizeMissingParameters(missingParams, toolSchema, context);
  const validation = validateParameters(toolSchema, providedParams);

  // Calculate confidence: 0 if missing params, otherwise based on validation
  let confidence = 0;
  if (missingParams.length === 0 && validation.invalidParams.length === 0) {
    confidence = 100;
  } else if (missingParams.length === 0 && validation.invalidParams.length > 0) {
    // Some params invalid, reduce confidence
    confidence = Math.max(0, 100 - (validation.invalidParams.length * 10));
  } else {
    // Missing params - confidence is 0
    confidence = 0;
  }

  // Per plan requirements: only accept 95%+ when all params are valid
  if (missingParams.length > 0 || validation.invalidParams.length > 0) {
    confidence = 0;
  }

  return {
    toolName,
    requiredParams,
    providedParams: providedParamsList,
    missingParams,
    categorization,
    validation,
    confidence,
  };
}

