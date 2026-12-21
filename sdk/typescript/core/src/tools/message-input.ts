import type { StandardJSONSchemaV1, StandardSchemaV1 } from '@standard-schema/spec';

interface Message {
  message: string;
}

export function messageInput(maxLength?: number): StandardSchemaV1<Message, Message> & StandardJSONSchemaV1 {
  const properties = {
    message: {
      description:
        maxLength === undefined ? 'JSON text matching the requested output schema.' : 'Complete response for the user.',
      type: 'string',
      minLength: 1,
      ...(maxLength === undefined ? {} : { maxLength }),
    },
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
        const { message } = input as Partial<Message>;
        if (typeof message !== 'string' || !message.length || (maxLength !== undefined && message.length > maxLength))
          return invalid;
        return { value: { message } };
      },
    },
  };
}
