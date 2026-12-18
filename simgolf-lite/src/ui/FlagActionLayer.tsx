import { useSyncExternalStore, type ComponentProps } from "react";
import { FlagActions } from "./FlagActions";
import type { createFlagPosition } from "./flagPosition";

export function FlagActionLayer({ position, ...props }: Omit<ComponentProps<typeof FlagActions>, "anchor"> & {
  position: ReturnType<typeof createFlagPosition>;
}) {
  const anchor = useSyncExternalStore(position.subscribe, position.read);
  return <FlagActions {...props} anchor={anchor} />;
}
