declare const statements: Record<
  'mysql' | 'postgres' | 'sqlite',
  Record<'insert' | 'acquire' | 'renew' | 'load' | 'save' | 'release' | 'discard', string>
>;
export default statements;
