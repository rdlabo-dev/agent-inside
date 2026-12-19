import { z } from 'zod';

export function screenStep(controls = []) {
  const visible = z
    .array(z.object({ id: z.int().nonnegative(), kind: z.enum(['input', 'open', 'press', 'manual']) }))
    .parse(controls);
  if (new Set(visible.map(c => c.id)).size !== visible.length) throw new TypeError('Duplicate control id');
  const inputs = visible.filter(c => c.kind === 'input').map(c => c.id);
  const actions = visible.filter(c => c.kind !== 'input').map(c => c.id);
  return z
    .strictObject({
      message: z.string().min(1).max(1200),
      fields: z
        .array(
          z.strictObject({
            id: inputs.length ? z.literal(inputs) : z.int().nonnegative(),
            value: z.string().max(1500),
          }),
        )
        .max(Math.min(inputs.length, 16))
        .refine(items => new Set(items.map(item => item.id)).size === items.length),
      replyOptions: z.array(z.string().trim().min(1).max(120)).min(2).max(4).optional(),
      clarification: z.enum(['yes_no', 'none']).optional(),
      action: actions.length ? z.literal(actions).nullable() : z.null(),
    })
    .refine(step => step.action === null || !step.fields.length)
    .refine(step => step.clarification !== 'yes_no' || step.replyOptions?.length === 2)
    .refine(
      step =>
        !step.replyOptions ||
        (new Set(step.replyOptions).size === step.replyOptions.length &&
          step.replyOptions.every(label => step.message.includes(label))),
    );
}
