/** Keeps the last answer of a calculation for as long as every input is the very same one. Only for work whose answer
 * depends on nothing but its inputs, and whose answer nobody changes. */
export function rememberLast<Inputs extends readonly unknown[], Answer>(work: (...inputs: Inputs) => Answer): (...inputs: Inputs) => Answer {
  let last: { readonly inputs: Inputs; readonly answer: Answer } | undefined;
  return (...inputs) => {
    if (last === undefined || last.inputs.length !== inputs.length || inputs.some((input, index) => !Object.is(input, last!.inputs[index]))) {
      last = { inputs, answer: work(...inputs) };
    }
    return last.answer;
  };
}

/** The same for what is made of the rows of a store: again only when the store says that a row has changed. */
export function rememberRows<Row, Answer>(work: (rows: Iterable<Row>) => Answer): (rows: Iterable<Row> & { readonly revision?: number }) => Answer {
  let last: { readonly rows: Iterable<Row>; readonly revision: number; readonly answer: Answer } | undefined;
  return (rows) => {
    const { revision } = rows;
    if (revision === undefined) return work(rows);
    if (last?.rows !== rows || last.revision !== revision) last = { rows, revision, answer: work(rows) };
    return last.answer;
  };
}
