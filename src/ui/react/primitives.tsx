import { Button as BaseButton } from '@base-ui/react/button';
import { Checkbox as BaseCheckbox } from '@base-ui/react/checkbox';
import { Menu as BaseMenu } from '@base-ui/react/menu';
import { Menubar as BaseMenubar } from '@base-ui/react/menubar';
import { Popover as BasePopover } from '@base-ui/react/popover';
import { Select as BaseSelect } from '@base-ui/react/select';
import { Tooltip as BaseTooltip } from '@base-ui/react/tooltip';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from 'cn';
import { Check, ChevronsUpDown, Circle, CircleDot } from 'lucide-react';
import {
  type ComponentProps,
  type ComponentPropsWithoutRef,
  forwardRef,
  type ReactElement,
  type ReactNode,
  useId,
} from 'react';

/* Maße und Farben stehen hier; cn (tailwind-merge) lässt ein className am
   Aufrufer verlässlich gewinnen. Namen wie bei shadcn. */
export const buttonVariants = cva(
  'inline-flex items-center gap-1.5 rounded-md border transition-colors focus-visible:outline focus-visible:outline-accent focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-50',
  {
    variants: {
      variant: {
        default: 'border-accent bg-accent text-bg hover:bg-accent/80',
        outline:
          'border-line bg-control text-text hover:bg-line aria-pressed:border-accent aria-pressed:text-accent',
        ghost:
          'cursor-pointer border-transparent text-muted hover:bg-line hover:text-text',
      },
      size: {
        default: 'h-8 justify-center px-2.5 text-sm',
        sm: 'h-8 justify-center px-2.5 text-xs',
        icon: 'size-8 justify-center',
        'icon-xs': 'size-5 flex-none justify-center rounded',
        chip: 'h-8 min-w-0 flex-1 justify-center text-xs',
        row: 'h-auto min-h-8 justify-start px-2.5 py-1 text-left text-xs',
      },
    },
    defaultVariants: { variant: 'default', size: 'default' },
  },
);

export type ButtonProps = Omit<
  ComponentPropsWithoutRef<typeof BaseButton>,
  'className'
> &
  VariantProps<typeof buttonVariants> & { className?: string };

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  function Button({ className, variant, size, ...props }, ref) {
    return (
      <BaseButton
        ref={ref}
        className={cn(buttonVariants({ variant, size }), className)}
        {...props}
      />
    );
  },
);

export function Input({ className, ...props }: ComponentProps<'input'>) {
  return (
    <input
      className={cn(
        'h-8 w-full min-w-0 rounded-md border border-line bg-control px-2 text-sm text-text outline-none placeholder:text-muted focus:border-accent disabled:opacity-50',
        className,
      )}
      {...props}
    />
  );
}

/** Feld und Knöpfe als ein Stück, mit nur einer Trennlinie. */
export function ButtonGroup({ children }: { children: ReactNode }) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: eine Knopfgruppe ist kein Formularabschnitt.
    <div
      role="group"
      className="flex [&>*:not(:first-child)]:rounded-l-none [&>*:not(:last-child)]:rounded-r-none [&>input]:w-0 [&>input]:flex-1 [&>input]:border-r-0"
    >
      {children}
    </div>
  );
}

const PANEL_TITLE =
  'text-[10px] font-semibold tracking-[0.08em] text-muted uppercase';

/** Überschrift in Werkzeug-Panels und Dialogen. */
export function PanelTitle({ className, ...props }: ComponentProps<'span'>) {
  return <span className={cn(PANEL_TITLE, className)} {...props} />;
}

export interface CheckboxProps {
  id?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  children: string;
}

export function Checkbox({
  id,
  checked,
  onChange,
  disabled,
  children,
}: CheckboxProps) {
  const generatedId = useId();
  const checkboxId = id ?? generatedId;
  return (
    <label
      htmlFor={checkboxId}
      className="flex cursor-pointer items-center gap-2 text-text"
    >
      <BaseCheckbox.Root
        id={checkboxId}
        nativeButton
        render={<button type="button" />}
        aria-label={children}
        className="flex size-4 items-center justify-center rounded border border-line bg-control data-[checked]:border-accent data-[checked]:bg-accent"
        checked={checked}
        disabled={disabled}
        onCheckedChange={(next) => onChange(next)}
      >
        <BaseCheckbox.Indicator className="text-bg">
          <svg viewBox="0 0 12 12" className="size-3" aria-hidden="true">
            <path
              d="M2 6.5 4.5 9 10 3"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </BaseCheckbox.Indicator>
      </BaseCheckbox.Root>
      <span>{children}</span>
    </label>
  );
}

export interface SelectOption<T extends string> {
  value: T;
  label: string;
  disabled?: boolean;
}

export interface SelectProps<T extends string> {
  id?: string;
  label: string;
  value: T;
  options: readonly SelectOption<T>[];
  onValueChange: (value: T) => void;
  disabled?: boolean;
}

/** Base-UI-Select mit den Tailwind-Klassen der Shell. */
export function Select<T extends string>({
  id,
  label,
  value,
  options,
  onValueChange,
  disabled,
}: SelectProps<T>) {
  return (
    <div className="grid gap-1 text-sm">
      <BaseSelect.Root
        items={options}
        value={value}
        disabled={disabled}
        onValueChange={(next) => {
          if (next !== null) onValueChange(next);
        }}
        modal={false}
      >
        <BaseSelect.Label className="cursor-default text-muted">
          {label}
        </BaseSelect.Label>
        <BaseSelect.Trigger
          id={id}
          className="flex h-8 w-full items-center justify-between gap-2 rounded-md border border-line bg-control px-2 text-left text-text outline-none hover:bg-line focus-visible:outline focus-visible:outline-accent focus-visible:outline-offset-2 data-[disabled]:cursor-not-allowed data-[disabled]:opacity-45"
        >
          <BaseSelect.Value />
          <BaseSelect.Icon className="text-muted">
            <ChevronsUpDown size={14} aria-hidden="true" />
          </BaseSelect.Icon>
        </BaseSelect.Trigger>
        <BaseSelect.Portal>
          <BaseSelect.Positioner
            className="z-[60] outline-none"
            align="start"
            sideOffset={4}
            alignItemWithTrigger={false}
          >
            <BaseSelect.Popup className="min-w-[var(--anchor-width)] rounded-md border border-line bg-panel p-1 text-text shadow-xl outline-none">
              <BaseSelect.List className="max-h-[var(--available-height)] overflow-y-auto">
                {options.map((option) => (
                  <BaseSelect.Item
                    key={option.value}
                    value={option.value}
                    disabled={option.disabled}
                    className="grid cursor-pointer grid-cols-[1rem_minmax(0,1fr)] items-center gap-2 rounded px-2 py-1.5 text-sm outline-none select-none data-[highlighted]:bg-control data-[disabled]:cursor-not-allowed data-[disabled]:opacity-50"
                  >
                    <BaseSelect.ItemIndicator className="col-start-1 text-accent">
                      <Check size={12} aria-hidden="true" />
                    </BaseSelect.ItemIndicator>
                    <BaseSelect.ItemText className="col-start-2">
                      {option.label}
                    </BaseSelect.ItemText>
                  </BaseSelect.Item>
                ))}
              </BaseSelect.List>
            </BaseSelect.Popup>
          </BaseSelect.Positioner>
        </BaseSelect.Portal>
      </BaseSelect.Root>
    </div>
  );
}

export interface MenubarProps {
  children: ReactNode;
  className?: string;
}

/** Gemeinsame, nicht-modale Base-UI-Menüleiste für die Shell-Menüs. */
export function Menubar({ children, className = '' }: MenubarProps) {
  return (
    <BaseMenubar
      modal={false}
      className={cn('flex flex-wrap items-center gap-2', className)}
    >
      {children}
    </BaseMenubar>
  );
}

export interface MenuProps {
  trigger: ReactElement;
  tooltip?: string;
  align?: 'start' | 'center' | 'end';
  children: ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  contentClassName?: string;
  inMenubar?: boolean;
}

export function Menu({
  trigger,
  tooltip,
  align = 'start',
  children,
  open,
  onOpenChange,
  contentClassName = 'p-1',
  inMenubar = false,
}: MenuProps) {
  return (
    <BaseMenu.Root
      modal={inMenubar ? undefined : false}
      open={open}
      onOpenChange={onOpenChange}
    >
      {tooltip ? (
        <Tooltip label={tooltip}>
          <BaseMenu.Trigger render={trigger} />
        </Tooltip>
      ) : (
        <BaseMenu.Trigger render={trigger} />
      )}
      <BaseMenu.Portal>
        <BaseMenu.Positioner
          className="z-50 outline-none"
          align={align}
          sideOffset={6}
        >
          <BaseMenu.Popup
            className={cn(
              'min-w-44 rounded-md border border-line bg-panel text-text shadow-xl',
              contentClassName,
            )}
          >
            {children}
          </BaseMenu.Popup>
        </BaseMenu.Positioner>
      </BaseMenu.Portal>
    </BaseMenu.Root>
  );
}

export interface MenuItemProps {
  disabled?: boolean;
  onClick?: () => void;
  children: ReactNode;
}

export function MenuItem({ disabled, onClick, children }: MenuItemProps) {
  return (
    <BaseMenu.Item
      className="flex cursor-pointer items-center gap-2 rounded px-3 py-1 text-sm outline-none data-[highlighted]:bg-control data-[disabled]:cursor-not-allowed data-[disabled]:opacity-50"
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </BaseMenu.Item>
  );
}

export interface MenuGroupProps {
  title: string;
  children: ReactNode;
}

export function MenuSeparator() {
  return <BaseMenu.Separator className="mx-1 my-1 h-px bg-line" />;
}

/** Base-UI-Menügruppe mit der bisherigen Kategorie-Beschriftung. */
export function MenuGroup({ title, children }: MenuGroupProps) {
  return (
    <BaseMenu.Group className="flex flex-col">
      <BaseMenu.GroupLabel className={cn(PANEL_TITLE, 'px-2 pt-1 pb-1')}>
        {title}
      </BaseMenu.GroupLabel>
      {children}
    </BaseMenu.Group>
  );
}

export interface MenuCheckboxItemProps {
  id?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  children: string;
}

/** Unabhängiger Schalter als echtes Base-UI-Menüelement. */
export function MenuCheckboxItem({
  id,
  checked,
  onChange,
  disabled,
  children,
}: MenuCheckboxItemProps) {
  return (
    <BaseMenu.CheckboxItem
      id={id}
      aria-label={children}
      label={children}
      className="grid cursor-pointer grid-cols-[1rem_minmax(0,1fr)] items-center gap-2 rounded px-2 py-1 text-sm outline-none select-none data-[highlighted]:bg-control data-[disabled]:cursor-not-allowed data-[disabled]:opacity-50"
      checked={checked}
      disabled={disabled}
      onCheckedChange={(next) => onChange(next)}
    >
      <BaseMenu.CheckboxItemIndicator className="col-start-1 text-accent">
        <Check size={12} aria-hidden="true" />
      </BaseMenu.CheckboxItemIndicator>
      <span className="col-start-2">{children}</span>
    </BaseMenu.CheckboxItem>
  );
}

export interface MenuRadioGroupProps {
  label: string;
  value: string;
  onValueChange: (value: string) => void;
  children: ReactNode;
}

/** Exklusiv wählbare Optionen innerhalb eines Menüs. */
export function MenuRadioGroup({
  label,
  value,
  onValueChange,
  children,
}: MenuRadioGroupProps) {
  return (
    <BaseMenu.RadioGroup
      aria-label={label}
      value={value}
      onValueChange={(next) => onValueChange(next)}
      className="flex flex-col"
    >
      {children}
    </BaseMenu.RadioGroup>
  );
}

export interface MenuRadioItemProps {
  id?: string;
  value: string;
  children: string;
}

export function MenuRadioItem({ id, value, children }: MenuRadioItemProps) {
  return (
    <BaseMenu.RadioItem
      id={id}
      value={value}
      aria-label={children}
      label={children}
      className="grid cursor-pointer grid-cols-[1rem_minmax(0,1fr)] items-center gap-2 rounded px-2 py-1 text-sm outline-none select-none data-[highlighted]:bg-control data-[disabled]:cursor-not-allowed data-[disabled]:opacity-50"
    >
      <BaseMenu.RadioItemIndicator
        keepMounted
        className="col-start-1 text-muted data-[checked]:hidden"
      >
        <Circle size={12} aria-hidden="true" />
      </BaseMenu.RadioItemIndicator>
      <BaseMenu.RadioItemIndicator className="col-start-1 text-accent data-[unchecked]:hidden">
        <CircleDot size={12} aria-hidden="true" />
      </BaseMenu.RadioItemIndicator>
      <span className="col-start-2">{children}</span>
    </BaseMenu.RadioItem>
  );
}

export interface PopoverProps {
  trigger: ReactElement;
  tooltip?: string;
  title?: string;
  align?: 'start' | 'center' | 'end';
  children: ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  contentClassName?: string;
}

export function Popover({
  trigger,
  tooltip,
  title,
  align = 'end',
  children,
  open,
  onOpenChange,
  contentClassName = '',
}: PopoverProps) {
  return (
    <BasePopover.Root open={open} onOpenChange={onOpenChange}>
      {tooltip ? (
        <Tooltip label={tooltip}>
          <BasePopover.Trigger render={trigger} />
        </Tooltip>
      ) : (
        <BasePopover.Trigger render={trigger} />
      )}
      <BasePopover.Portal>
        <BasePopover.Positioner
          className="z-50 outline-none"
          align={align}
          sideOffset={6}
        >
          <BasePopover.Popup
            className={cn(
              'rounded-md border border-line bg-panel p-3 text-text shadow-xl',
              contentClassName,
            )}
          >
            {title && (
              <BasePopover.Title className="mb-2 font-semibold">
                {title}
              </BasePopover.Title>
            )}
            {children}
          </BasePopover.Popup>
        </BasePopover.Positioner>
      </BasePopover.Portal>
    </BasePopover.Root>
  );
}

/** Ein Provider für die gesamte Shell; benachbarte Tooltips öffnen ohne Wartezeit. */
export const TooltipProvider = BaseTooltip.Provider;

export interface TooltipProps {
  label: string;
  side?: 'top' | 'right' | 'bottom' | 'left';
  children: ReactElement;
}

export function Tooltip({ label, side = 'top', children }: TooltipProps) {
  return (
    <BaseTooltip.Root>
      <BaseTooltip.Trigger render={children} />
      <BaseTooltip.Portal>
        <BaseTooltip.Positioner
          className="z-50 outline-none"
          side={side}
          sideOffset={8}
        >
          <BaseTooltip.Popup
            role="tooltip"
            className="rounded border border-line bg-text px-2 py-1 text-xs text-bg shadow-lg"
          >
            {label}
          </BaseTooltip.Popup>
        </BaseTooltip.Positioner>
      </BaseTooltip.Portal>
    </BaseTooltip.Root>
  );
}
