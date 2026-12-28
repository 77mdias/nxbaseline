import { useSyncExternalStore } from "react";

const never = () => () => {};

/** False in the HTML of the server, and so without JavaScript; true as soon as the script runs. */
export const useHydrated = () => useSyncExternalStore(never, () => true, () => false);
