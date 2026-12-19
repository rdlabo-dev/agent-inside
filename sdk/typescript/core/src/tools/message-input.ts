import type { StandardJSONSchemaV1, StandardSchemaV1 } from '@standard-schema/spec';

interface Message {
  message: string;
  clarification?: 'yes_no' | 'none';
  options?: unknown;
}

// The model supplies every field. A provider may omit presentation hints
// without invalidating an otherwise usable question.
export function messageInput(
  kind: 'question' | 'answer' | 'task',
  maxLength?: number,
): StandardSchemaV1<Message, Message> & StandardJSONSchemaV1 {
  const properties = {
    message: {
      description:
        kind === 'task'
          ? 'Task to perform.'
          : maxLength === undefined
            ? 'JSON text matching the requested output schema.'
            : kind === 'question'
              ? 'Question including any offered options verbatim.'
              : 'Complete response for the user.',
      type: 'string',
      minLength: 1,
      ...(maxLength === undefined ? {} : { maxLength }),
    },
    ...(kind === 'question' && {
      clarification: {
        description: 'Use yes_no only for two explicit yes/no choices.',
        type: 'string',
        enum: ['yes_no', 'none'],
      },
      options: {
        description: 'Two to four choices copied from the question in order, or an empty array for free text.',
        type: 'array',
        items: { type: 'string' },
        maxItems: 4,
      },
    }),
  };
  function shape() {
    return {
      type: 'object',
      properties,
      required: Object.keys(properties),
      additionalProperties: false,
    };
  }
  const invalid = { issues: [{ message: 'Expected a message' }] };
  return {
    '~standard': {
      version: 1,
      vendor: 'agent-inside',
      jsonSchema: { input: shape, output: shape },
      validate(input) {
        if (
          !input ||
          typeof input !== 'object' ||
          !Object.hasOwn(input, 'message') ||
          Object.keys(input).some(key => !Object.hasOwn(properties, key))
        )
          return invalid;
        const { message, clarification, options } = input as Partial<Message>;
        if (typeof message !== 'string' || !message.length || (maxLength !== undefined && message.length > maxLength))
          return invalid;
        if (kind === 'task') return message.trim() ? { value: { message: message.trim() } } : invalid;
        if (clarification !== undefined && clarification !== 'yes_no' && clarification !== 'none') return invalid;
        return { value: kind === 'question' ? { message, clarification, options } : { message } };
      },
    },
  };
}
