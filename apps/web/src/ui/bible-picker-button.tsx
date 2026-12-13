import type { ComponentProps } from "react";
import { IconButton } from "./button";
import { useFloatingDrawer } from "./floating-drawer";

/** The same contextual return control in Bible reading and both writing forms. */
export function BiblePickerButton(
  props: Omit<ComponentProps<typeof IconButton>, "className" | "variant">,
) {
  const drawer = useFloatingDrawer();
  return (
    <IconButton
      {...props}
      {...drawer}
      variant="secondary"
      className="bible-picker-return"
    />
  );
}
