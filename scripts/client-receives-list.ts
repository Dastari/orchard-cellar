/** What the world gives to a signed-in client: every public table and view with its columns, and where one player's rows reach another. */
export interface ClientReceives {
  /** Rows of everybody and everything, wherever they are. */
  readonly tables: Readonly<Record<string, readonly string[]>>;
  /** Rows the world chooses for whoever asks. `perCaller` is false when everybody gets the same. */
  readonly views: Readonly<Record<string, { readonly columns: readonly string[]; readonly perCaller: boolean }>>;
  /** Tables and views in which a player finds another one. */
  readonly showOthers: readonly string[];
}

interface Named { readonly some?: string }
interface Schema {
  readonly typespace: { readonly types: readonly { readonly Product?: { readonly elements: readonly { readonly name: Named }[] } }[] };
  readonly tables: readonly { readonly name: string; readonly product_type_ref: number; readonly table_access: object }[];
  readonly misc_exports: readonly { readonly View?: { readonly name: string; readonly is_public: boolean; readonly is_anonymous: boolean; readonly return_type: unknown } }[];
}
const byName = <T>(entries: readonly (readonly [string, T])[]): Record<string, T> => Object.fromEntries([...entries].sort(([one], [two]) => one < two ? -1 : 1));

/** The row a view returns: a list of rows, or one row that may be missing. */
function rowType(type: unknown): number {
  const ref = /"Ref":(\d+)/u.exec(JSON.stringify(type));
  if (ref === null) throw new Error(`A view returns no row: ${JSON.stringify(type).slice(0, 120)}`);
  return Number(ref[1]);
}

/** Reads the answer of `/v1/database/<name>/schema?version=9`. */
export function clientReceives(schema: Schema): Omit<ClientReceives, 'showOthers'> {
  const columns = (ref: number): readonly string[] => {
    const names = schema.typespace.types[ref]?.Product?.elements.map(({ name }) => name.some ?? '');
    if (names === undefined || names.length === 0 || names.includes('')) throw new Error(`A row without named columns: type ${ref}`);
    return names;
  };
  const tables = schema.tables.filter(table => 'Public' in table.table_access).map(table => [table.name, columns(table.product_type_ref)] as const);
  const views = schema.misc_exports.flatMap(({ View }) => View?.is_public ? [[View.name, { columns: columns(rowType(View.return_type)), perCaller: !View.is_anonymous }] as const] : []);
  if (tables.length === 0 || views.length === 0) throw new Error('The world gives a client nothing: that is not its schema');
  return { tables: byName(tables), views: byName(views) };
}

/** Every difference, in words that say what to decide. */
export function changesOf(listed: ClientReceives, now: ClientReceives): readonly string[] {
  const changes: string[] = [];
  const compare = (what: string, before: Readonly<Record<string, readonly string[]>>, after: Readonly<Record<string, readonly string[]>>): void => {
    for (const name of new Set([...Object.keys(before), ...Object.keys(after)])) {
      const old = before[name], fresh = after[name];
      if (old === undefined) changes.push(`new ${what} ${name}: ${fresh!.join(', ')}`);
      else if (fresh === undefined) changes.push(`${what} ${name} is gone`);
      else {
        for (const column of fresh) if (!old.includes(column)) changes.push(`new column ${name}.${column}`);
        for (const column of old) if (!fresh.includes(column)) changes.push(`column ${name}.${column} is gone`);
      }
    }
  };
  const columnsOf = (views: ClientReceives['views']) => Object.fromEntries(Object.entries(views).map(([name, { columns }]) => [name, columns]));
  compare('public table', listed.tables, now.tables); compare('view', columnsOf(listed.views), columnsOf(now.views));
  for (const [name, { perCaller }] of Object.entries(now.views)) if (listed.views[name] !== undefined && listed.views[name].perCaller !== perCaller) {
    changes.push(`view ${name} is now worked out ${perCaller ? 'for each caller' : 'once for everybody'}`);
  }
  for (const name of now.showOthers) if (!listed.showOthers.includes(name)) changes.push(`${name} now shows one player to another`);
  for (const name of listed.showOthers) if (!now.showOthers.includes(name)) changes.push(`${name} no longer shows one player to another`);
  return changes;
}

/** One line for each table and view, so that a change is one line of a pull request. */
export function written({ tables, views, showOthers }: ClientReceives): string {
  const lines = (entries: Readonly<Record<string, unknown>>) => Object.entries(entries).map(([name, value]) => `    ${JSON.stringify(name)}: ${JSON.stringify(value)}`).join(',\n');
  return `{\n  "tables": {\n${lines(tables)}\n  },\n  "views": {\n${lines(views)}\n  },\n  "showOthers": ${JSON.stringify([...showOthers].sort())}\n}\n`;
}
