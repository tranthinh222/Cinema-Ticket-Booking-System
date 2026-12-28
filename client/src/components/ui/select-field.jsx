import { Children, isValidElement, useEffect, useRef, useState } from "react";
import { Check, ChevronDown, ChevronUp } from "lucide-react";
import { Select } from "radix-ui";
import { cn } from "@/lib/utils";

const EMPTY_OPTION = "__select_empty_option__";

function readOptions(children) {
  return Children.toArray(children).flatMap((child) => {
    if (!isValidElement(child)) return [];
    if (child.type === "optgroup") return readOptions(child.props.children).map((option) => ({ ...option, group: child.props.label }));
    if (child.type !== "option") return [];
    return [{ value: String(child.props.value ?? ""), label: child.props.children, disabled: child.props.disabled }];
  });
}

// Keep the existing select/option API while sharing one accessible dropdown UI.
export function SelectField({ children, className, value, defaultValue, onChange, name, id, disabled, required, placeholder, ...props }) {
  const options = readOptions(children);
  const groups = [];
  for (const option of options) {
    if (!groups.length || groups.at(-1).label !== option.group) groups.push({ label: option.group, options: [] });
    groups.at(-1).options.push(option);
  }
  const emptyLabel = options.find((option) => option.value === "")?.label;
  const initialValue = String(defaultValue ?? options[0]?.value ?? "");
  const [internalValue, setInternalValue] = useState(initialValue);
  const trigger = useRef(null);
  const controlled = value !== undefined;
  const selected = controlled ? String(value ?? "") : internalValue;

  useEffect(() => {
    if (controlled) return;
    const form = trigger.current?.closest("form");
    if (!form) return;
    const reset = () => setInternalValue(initialValue);
    form.addEventListener("reset", reset);
    return () => form.removeEventListener("reset", reset);
  }, [controlled, initialValue]);

  function change(next) {
    const actual = next === EMPTY_OPTION ? "" : next;
    if (!controlled) setInternalValue(actual);
    onChange?.({ target: { value: actual, name } });
  }

  return <Select.Root value={selected} onValueChange={change} name={name} disabled={disabled} required={required}>
    <Select.Trigger ref={trigger} id={id} data-slot="select-field" className={cn("flex min-h-11 w-full min-w-0 cursor-pointer items-center justify-between gap-2 rounded-lg border border-input bg-background px-3 text-left text-sm text-foreground outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50", className)} {...props}>
      <span className="min-w-0 truncate"><Select.Value placeholder={emptyLabel ?? placeholder ?? "Chọn một mục"} /></span>
      <Select.Icon><ChevronDown aria-hidden="true" className="size-4 shrink-0 opacity-70" /></Select.Icon>
    </Select.Trigger>
    <Select.Portal>
      <Select.Content position="popper" sideOffset={4} className="z-50 max-h-[min(20rem,var(--radix-select-content-available-height))] w-[var(--radix-select-trigger-width)] overflow-hidden rounded-lg border bg-popover text-popover-foreground shadow-md">
        <Select.ScrollUpButton className="flex h-6 items-center justify-center bg-popover"><ChevronUp aria-hidden="true" className="size-4" /></Select.ScrollUpButton>
        <Select.Viewport className="p-1">
          {groups.map((group, groupIndex) => <Select.Group key={`${group.label ?? "default"}-${groupIndex}`}>
            {group.label && <Select.Label className="px-2 py-1.5 text-xs font-semibold text-muted-foreground">{group.label}</Select.Label>}
            {group.options.map((option, index) => <Select.Item key={`${option.value}-${index}`} value={option.value || EMPTY_OPTION} data-value={option.value} disabled={option.disabled} className="relative flex min-h-9 cursor-default select-none items-center rounded-md py-1.5 pr-8 pl-2 text-sm outline-none focus:bg-accent focus:text-accent-foreground data-[disabled]:opacity-50">
              <Select.ItemText className="whitespace-normal break-words">{option.label}</Select.ItemText>
              <Select.ItemIndicator className="absolute right-2"><Check aria-hidden="true" className="size-4" /></Select.ItemIndicator>
            </Select.Item>)}
          </Select.Group>)}
        </Select.Viewport>
        <Select.ScrollDownButton className="flex h-6 items-center justify-center bg-popover"><ChevronDown aria-hidden="true" className="size-4" /></Select.ScrollDownButton>
      </Select.Content>
    </Select.Portal>
  </Select.Root>;
}
