import { Button as BaseButton } from '@base-ui/react/button';
import { Checkbox as BaseCheckbox } from '@base-ui/react/checkbox';
import { Collapsible as BaseCollapsible } from '@base-ui/react/collapsible';
import { Menu as BaseMenu } from '@base-ui/react/menu';
import { Menubar as BaseMenubar } from '@base-ui/react/menubar';
import { Popover as BasePopover } from '@base-ui/react/popover';
import { Radio as BaseRadio } from '@base-ui/react/radio';
import { RadioGroup as BaseRadioGroup } from '@base-ui/react/radio-group';
import { Select as BaseSelect } from '@base-ui/react/select';
import { Toggle as BaseToggle } from '@base-ui/react/toggle';
import { ToggleGroup as BaseToggleGroup } from '@base-ui/react/toggle-group';
import { Tooltip as BaseTooltip } from '@base-ui/react/tooltip';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from 'cn';
import {
  Check,
  ChevronRight,
  ChevronsUpDown,
  Circle,
  CircleDot,
} from 'lucide-react';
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
        plain: 'cursor-pointer border-transparent',
        link: 'cursor-pointer border-transparent underline hover:text-text',
      },
      size: {
        inline: 'h-auto border-0 p-0 text-left text-xs',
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

/** Runder Farbknopf: Farbwahl und Zeigen/Verstecken. */
export const swatchClass =
  'flex size-5 flex-none cursor-pointer items-center justify-center rounded-full border border-line focus-visible:outline focus-visible:outline-accent focus-visible:outline-offset-2';

export const Swatch = forwardRef<
  HTMLButtonElement,
  Omit<ButtonProps, 'variant' | 'size'>
>(function Swatch({ className, ...props }, ref) {
  return (
    <BaseButton ref={ref} className={cn(swatchClass, className)} {...props} />
  );
});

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

const segmentClass = cn(
  buttonVariants({ variant: 'outline', size: 'chip' }),
  'relative rounded-none first:rounded-l-md last:rounded-r-md not-first:-ml-px aria-pressed:z-10 focus-visible:z-20',
);

/** Verbundene Knöpfe, von denen genau einer gedrückt ist. */
export function ToggleGroup<T extends string | number>({
  label,
  value,
  options,
  onValueChange,
}: {
  label: string;
  value: T;
  options: readonly { value: T; label: string; ariaLabel?: string }[];
  onValueChange: (value: T) => void;
}) {
  return (
    <BaseToggleGroup
      aria-label={label}
      className="flex min-w-0 flex-1"
      value={[String(value)]}
      onValueChange={(next) => {
        // erneutes Klicken auf den gedrückten Knopf ändert nichts
        const picked = options.find((o) => String(o.value) === next[0]);
        if (picked) onValueChange(picked.value);
      }}
    >
      {options.map((option) => (
        <BaseToggle
          key={option.value}
          value={String(option.value)}
          aria-label={option.ariaLabel}
          className={segmentClass}
        >
          {option.label}
        </BaseToggle>
      ))}
    </BaseToggleGroup>
  );
}

/** Verbundene Schalter, jeder für sich an oder aus. */
export function ToggleSet({
  label,
  options,
}: {
  label: string;
  options: readonly {
    label: string;
    hint: string;
    pressed: boolean;
    disabled?: boolean;
    onPressedChange: (pressed: boolean) => void;
  }[];
}) {
  return (
    <fieldset aria-label={label} className="flex min-w-0 flex-1">
      {options.map((option) => (
        <Tooltip key={option.label} label={option.hint}>
          <BaseToggle
            className={segmentClass}
            pressed={option.pressed}
            disabled={option.disabled ?? false}
            onPressedChange={option.onPressedChange}
          >
            {option.label}
          </BaseToggle>
        </Tooltip>
      ))}
    </fieldset>
  );
}

export const RadioGroup = BaseRadioGroup;

/** Dieselben Kreise wie die Radio-Einträge im Menü, nur größer. */
export function RadioGroupItem({
  className,
  ...props
}: Omit<ComponentProps<typeof BaseRadio.Root>, 'className'> & {
  className?: string;
}) {
  return (
    <BaseRadio.Root
      nativeButton
      render={<button type="button" />}
      className={cn(
        'flex size-4 flex-none cursor-pointer items-center justify-center rounded-full text-muted focus-visible:outline focus-visible:outline-accent focus-visible:outline-offset-2 data-[checked]:text-accent',
        className,
      )}
      {...props}
    >
      <BaseRadio.Indicator
        keepMounted
        className="data-[checked]:hidden"
        render={<Circle size={16} aria-hidden="true" />}
      />
      <BaseRadio.Indicator className="relative flex">
        <Circle size={16} aria-hidden="true" />
        <span className="absolute inset-0 m-auto size-1 rounded-full bg-current" />
      </BaseRadio.Indicator>
    </BaseRadio.Root>
  );
}

export const Collapsible = BaseCollapsible.Root;

export function CollapsibleTrigger({
  className,
  children,
  ...props
}: Omit<ComponentProps<typeof BaseCollapsible.Trigger>, 'className'> & {
  className?: string;
}) {
  return (
    <BaseCollapsible.Trigger
      className={cn(
        'group flex w-full cursor-pointer items-center gap-1.5 text-left focus-visible:outline focus-visible:outline-accent focus-visible:outline-offset-2',
        className,
      )}
      {...props}
    >
      <ChevronRight
        size={14}
        aria-hidden="true"
        className="flex-none transition-transform group-data-[panel-open]:rotate-90 motion-reduce:transition-none"
      />
      {children}
    </BaseCollapsible.Trigger>
  );
}

/** Bleibt eingehängt, damit Canvas und Listen zugeklappt weiterleben. */
export function CollapsibleContent({ children }: { children: ReactNode }) {
  return (
    <BaseCollapsible.Panel
      keepMounted
      className="h-[var(--collapsible-panel-height)] overflow-clip [overflow-clip-margin:4px] transition-[height] duration-150 ease-out data-[ending-style]:h-0 data-[starting-style]:h-0 motion-reduce:transition-none"
    >
      {children}
    </BaseCollapsible.Panel>
  );
}

/** Eine Taste, wie bei shadcn; Mono mit durchgestrichener Null. */
export function Kbd({ className, ...props }: ComponentProps<'kbd'>) {
  return (
    <kbd
      className={cn(
        'inline-flex h-5 min-w-5 items-center justify-center rounded-sm bg-bg/15 px-1 font-mono text-xs font-medium slashed-zero select-none',
        className,
      )}
      {...props}
    />
  );
}

const PANEL_TITLE =
  'font-heading text-[10px] font-semibold tracking-[0.08em] text-muted uppercase chart:text-xs';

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
  /** die Beschriftung nur für Screenreader */
  hideLabel?: boolean;
}

/** Base-UI-Select mit den Tailwind-Klassen der Shell. */
export function Select<T extends string>({
  id,
  label,
  value,
  options,
  onValueChange,
  disabled,
  hideLabel,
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
        <BaseSelect.Label
          className={hideLabel ? 'sr-only' : 'cursor-default text-muted'}
        >
          {label}
        </BaseSelect.Label>
        <BaseSelect.Trigger
          id={id}
          className="flex h-8 w-full items-center justify-between gap-2 rounded-md border border-line bg-control px-2 text-left text-text hover:bg-line focus-visible:outline focus-visible:outline-accent focus-visible:outline-offset-2 data-[disabled]:cursor-not-allowed data-[disabled]:opacity-45"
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

export type MenuItemProps = Omit<
  ComponentProps<typeof BaseMenu.Item>,
  'className'
> & { className?: string };

/** Reicht Props und Ref durch, damit ein Tooltip den Eintrag umschließen kann. */
export const MenuItem = forwardRef<HTMLElement, MenuItemProps>(
  function MenuItem({ className, ...props }, ref) {
    return (
      <BaseMenu.Item
        ref={ref}
        className={cn(
          'flex cursor-pointer items-center gap-2 rounded px-3 py-1 text-sm outline-none data-[highlighted]:bg-control data-[disabled]:cursor-not-allowed data-[disabled]:opacity-50',
          className,
        )}
        {...props}
      />
    );
  },
);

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
  /** die Taste dazu, sofern es eine gibt */
  shortcut?: string;
  /** Abstand zum Auslöser */
  offset?: number;
  children: ReactElement;
}

export function Tooltip({
  label,
  side = 'top',
  shortcut,
  offset = 8,
  children,
}: TooltipProps) {
  return (
    <BaseTooltip.Root>
      <BaseTooltip.Trigger render={children} />
      <BaseTooltip.Portal>
        <BaseTooltip.Positioner
          className="z-50 outline-none"
          side={side}
          sideOffset={offset}
        >
          <BaseTooltip.Popup
            role="tooltip"
            className="max-w-xs rounded border border-line bg-text px-2 py-1 text-xs break-words text-bg shadow-lg"
          >
            {label}
            {shortcut && <Kbd className="ml-2">{shortcut}</Kbd>}
          </BaseTooltip.Popup>
        </BaseTooltip.Positioner>
      </BaseTooltip.Portal>
    </BaseTooltip.Root>
  );
}
