import ts from 'typescript';

/** A bundler can emit a direct re-export instead of an import and a local export.
 * Both load the target immediately, including in the transitive gameplay graph. */
export function staticImports(source: string): string[] {
  const file = ts.createSourceFile('chunk.js', source, ts.ScriptTarget.Latest, false, ts.ScriptKind.JS);
  const chunks: string[] = [];
  for (const statement of file.statements) {
    if (!ts.isImportDeclaration(statement) && !ts.isExportDeclaration(statement)) continue;
    const path = statement.moduleSpecifier;
    if (path && ts.isStringLiteral(path) && path.text.startsWith('./')) chunks.push(path.text.slice(2));
  }
  return chunks;
}
