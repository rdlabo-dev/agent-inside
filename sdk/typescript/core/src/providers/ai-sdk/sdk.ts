// Keep the optional peer resolvable by bundlers only when installed.
export function loadSdk() {
  return import('ai').catch((cause: unknown) => {
    throw new Error('AI SDK models require the optional "ai" package.', { cause });
  });
}
