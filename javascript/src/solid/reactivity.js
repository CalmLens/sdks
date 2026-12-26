// What differs between Solid 1 and 2, whose compilers both build these components from source.
import { $PROXY, createContext, createEffect, untrack } from "solid-js";

/** The defaults a `CalmLensProvider` gives, as an accessor. */
export const CalmLensContext = createContext(() => ({}));

// A context is its own provider from Solid 2.
const isSolid2 = typeof CalmLensContext === "function";
export const ContextProvider = isSolid2 ? CalmLensContext : CalmLensContext.Provider;

/** Applies what `read` returns once the component is on the page, and again when it changes. */
export const watch = (read, apply) => {
  if (isSolid2) {
    createEffect(read, (value) => {
      apply(value);
    });
  } else {
    createEffect(() => {
      const value = read();
      untrack(() => apply(value));
    });
  }
};

/** What a store holds now. Reading all of it is what makes a change anywhere in it apply. */
export const plain = (value) => {
  if (typeof value !== "object" || value === null || !($PROXY in value)) return value;
  return Array.isArray(value)
    ? value.map(plain)
    : Object.fromEntries(Object.entries(value).map(([name, entry]) => [name, plain(entry)]));
};

/** Reads the named props that are set. */
export const readProps = (props, names) => {
  const values = {};
  for (const name of names) {
    const value = props[name];
    if (value !== undefined) values[name] = plain(value);
  }
  return values;
};

/** Gives a ref what it holds. Solid compiles a variable's ref to a function that sets it. */
export const giveRef = (ref, value) => {
  if (Array.isArray(ref)) for (const each of ref) giveRef(each, value);
  else if (typeof ref === "function") ref(value);
};
