export interface Prompt {
  name: string;
  description: string;
  arguments?: Array<{
    name: string;
    description: string;
    required?: boolean;
  }>;
}

export const prompts: Record<string, Prompt> = {};

// Generate prompt messages based on prompt name and arguments
export function generatePromptMessages(promptName: string, args: Record<string, any>) {
  return [];
}
