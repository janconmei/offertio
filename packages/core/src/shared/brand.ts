declare const brandSymbol: unique symbol;

/** Nominal typing helper: `number & Brand<'Rappen'>` cannot be confused with a plain number. */
export type Brand<Name extends string> = { readonly [brandSymbol]: Name };
