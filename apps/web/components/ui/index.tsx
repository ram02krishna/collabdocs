'use client';

import * as Dialog from '@radix-ui/react-dialog';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import * as PopoverPrimitive from '@radix-ui/react-popover';
import * as TooltipPrimitive from '@radix-ui/react-tooltip';
import { Check, ChevronDown, Loader2, X } from 'lucide-react';
import {
  forwardRef,
  type ButtonHTMLAttributes,
  type ComponentPropsWithoutRef,
  type ElementRef,
  type InputHTMLAttributes,
  type ReactNode,
} from 'react';
import { cn, initials } from '@/lib/cn';

/* -------------------------------------------------------------------------------------------- */
/* Buttons                                                                                       */
/* -------------------------------------------------------------------------------------------- */

type ButtonVariant = 'primary' | 'secondary' | 'soft' | 'ghost' | 'danger' | 'danger-ghost';
type ButtonSize = 'sm' | 'md' | 'lg';

const VARIANTS: Record<ButtonVariant, string> = {
  primary:
    'bg-brand text-brand-fg shadow-[inset_0_1px_0_rgb(255_255_255/0.18),0_1px_2px_rgb(var(--shadow)/0.18)] hover:brightness-105 active:brightness-95',
  secondary:
    'border border-line bg-surface text-fg shadow-card hover:border-line-strong hover:bg-subtle active:bg-hover',
  soft: 'bg-brand-soft text-brand-ink hover:brightness-95 active:brightness-90',
  ghost: 'text-muted hover:bg-subtle hover:text-fg active:bg-hover',
  danger:
    'bg-danger-solid text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.16),0_1px_2px_rgb(var(--shadow)/0.18)] hover:brightness-105 active:brightness-95',
  'danger-ghost': 'text-danger hover:bg-danger-soft active:brightness-95',
};
const SIZES: Record<ButtonSize, string> = {
  sm: 'h-8 gap-1.5 rounded-[10px] px-3 text-[13px]',
  md: 'h-9 gap-2 rounded-[10px] px-3.5 text-sm',
  lg: 'h-11 gap-2 rounded-xl px-5 text-sm',
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  icon?: ReactNode;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    variant = 'secondary',
    size = 'md',
    loading = false,
    icon,
    className,
    children,
    disabled,
    type = 'button',
    ...rest
  },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      className={cn(
        'inline-flex select-none items-center justify-center whitespace-nowrap font-medium transition-[background,box-shadow,filter,transform] duration-150 active:scale-[0.98] disabled:pointer-events-none disabled:opacity-50',
        VARIANTS[variant],
        SIZES[size],
        className,
      )}
      {...rest}
    >
      {loading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : icon}
      {children}
    </button>
  );
});

export interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  label: string;
  shortcut?: string;
  active?: boolean;
  size?: 'sm' | 'md' | 'lg';
  tone?: 'default' | 'danger';
  tooltipSide?: 'top' | 'right' | 'bottom' | 'left';
  /** Hide the tooltip (e.g. when the button already shows a visible label). */
  noTooltip?: boolean;
}

const ICON_SIZES = {
  sm: 'h-7 w-7 rounded-lg',
  md: 'h-8 w-8 rounded-[10px]',
  lg: 'h-10 w-10 rounded-xl',
};

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  {
    label,
    shortcut,
    active,
    size = 'md',
    tone = 'default',
    tooltipSide = 'bottom',
    noTooltip,
    className,
    children,
    type = 'button',
    ...rest
  },
  ref,
) {
  const button = (
    <button
      ref={ref}
      type={type}
      aria-label={label}
      aria-pressed={active}
      className={cn(
        'inline-flex shrink-0 items-center justify-center transition-[background,color,transform] duration-150 active:scale-95 disabled:pointer-events-none disabled:opacity-40',
        ICON_SIZES[size],
        active
          ? 'bg-brand-soft text-brand-ink'
          : tone === 'danger'
            ? 'text-muted hover:bg-danger-soft hover:text-danger'
            : 'text-muted hover:bg-subtle hover:text-fg',
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
  if (noTooltip) return button;
  return (
    <Tip label={label} shortcut={shortcut} side={tooltipSide}>
      {button}
    </Tip>
  );
});

/* -------------------------------------------------------------------------------------------- */
/* Tooltip, Popover, Menu                                                                        */
/* -------------------------------------------------------------------------------------------- */

export const TooltipProvider = TooltipPrimitive.Provider;

export function Kbd({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <kbd
      className={cn(
        'inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-[5px] border border-line-strong bg-subtle px-1 font-sans text-[10px] font-semibold leading-none text-muted',
        className,
      )}
    >
      {children}
    </kbd>
  );
}

export function Tip({
  label,
  shortcut,
  side = 'bottom',
  children,
}: {
  label: string;
  shortcut?: string;
  side?: 'top' | 'right' | 'bottom' | 'left';
  children: ReactNode;
}) {
  return (
    <TooltipPrimitive.Root delayDuration={400}>
      <TooltipPrimitive.Trigger asChild>{children}</TooltipPrimitive.Trigger>
      <TooltipPrimitive.Portal>
        <TooltipPrimitive.Content
          side={side}
          sideOffset={8}
          collisionPadding={8}
          className="z-[80] flex animate-pop-in items-center gap-2 rounded-lg bg-fg px-2.5 py-1.5 text-xs font-medium text-bg shadow-pop"
        >
          {label}
          {shortcut ? (
            <span className="rounded bg-bg/15 px-1 py-px text-[10px] font-semibold opacity-80">
              {shortcut}
            </span>
          ) : null}
        </TooltipPrimitive.Content>
      </TooltipPrimitive.Portal>
    </TooltipPrimitive.Root>
  );
}

export const Popover = PopoverPrimitive.Root;
export const PopoverTrigger = PopoverPrimitive.Trigger;
export const PopoverAnchor = PopoverPrimitive.Anchor;

export const PopoverContent = forwardRef<
  ElementRef<typeof PopoverPrimitive.Content>,
  ComponentPropsWithoutRef<typeof PopoverPrimitive.Content>
>(function PopoverContent({ className, align = 'center', sideOffset = 10, ...props }, ref) {
  return (
    <PopoverPrimitive.Portal>
      <PopoverPrimitive.Content
        ref={ref}
        align={align}
        sideOffset={sideOffset}
        collisionPadding={12}
        className={cn(
          'z-[70] origin-[var(--radix-popover-content-transform-origin)] animate-pop-in rounded-2xl bg-surface p-3 shadow-pop focus:outline-none focus-visible:ring-0 focus-visible:ring-offset-0',
          className,
        )}
        {...props}
      />
    </PopoverPrimitive.Portal>
  );
});

export const Menu = DropdownMenu.Root;
export const MenuTrigger = DropdownMenu.Trigger;

export const MenuContent = forwardRef<
  ElementRef<typeof DropdownMenu.Content>,
  ComponentPropsWithoutRef<typeof DropdownMenu.Content>
>(function MenuContent({ className, sideOffset = 8, align = 'start', ...props }, ref) {
  return (
    <DropdownMenu.Portal>
      <DropdownMenu.Content
        ref={ref}
        sideOffset={sideOffset}
        align={align}
        collisionPadding={12}
        className={cn(
          'z-[70] min-w-[200px] origin-[var(--radix-dropdown-menu-content-transform-origin)] animate-pop-in rounded-2xl bg-surface p-1.5 shadow-pop focus-visible:ring-0 focus-visible:ring-offset-0',
          className,
        )}
        {...props}
      />
    </DropdownMenu.Portal>
  );
});

export const MenuItem = forwardRef<
  ElementRef<typeof DropdownMenu.Item>,
  ComponentPropsWithoutRef<typeof DropdownMenu.Item> & {
    icon?: ReactNode;
    shortcut?: string;
    tone?: 'default' | 'danger';
  }
>(function MenuItem({ className, icon, shortcut, tone = 'default', children, ...props }, ref) {
  return (
    <DropdownMenu.Item
      ref={ref}
      className={cn(
        'flex cursor-pointer select-none items-center gap-2.5 rounded-[10px] px-2.5 py-2 text-sm outline-none transition-colors data-[disabled]:pointer-events-none data-[disabled]:opacity-40',
        tone === 'danger'
          ? 'text-danger data-[highlighted]:bg-danger-soft'
          : 'text-fg data-[highlighted]:bg-subtle',
        className,
      )}
      {...props}
    >
      {icon ? (
        <span
          className={cn(
            'flex h-4 w-4 shrink-0 items-center justify-center',
            tone === 'danger' ? 'text-danger' : 'text-muted',
          )}
        >
          {icon}
        </span>
      ) : null}
      <span className="min-w-0 flex-1">{children}</span>
      {shortcut ? <span className="text-[11px] font-medium text-faint">{shortcut}</span> : null}
    </DropdownMenu.Item>
  );
});

export function MenuSeparator() {
  return <DropdownMenu.Separator className="-mx-1.5 my-1.5 h-px bg-line" />;
}

export function MenuLabel({ children }: { children: ReactNode }) {
  return (
    <DropdownMenu.Label className="px-2.5 pb-1 pt-1.5 text-xs font-semibold text-faint">
      {children}
    </DropdownMenu.Label>
  );
}

export interface SelectOption<T extends string = string> {
  value: T;
  label: string;
  description?: string;
}

export function Select<T extends string>({
  value,
  onChange,
  options,
  label,
  size = 'md',
  disabled,
  align = 'start',
  className,
  menuClassName,
}: {
  value: T;
  onChange: (value: T) => void;
  options: readonly SelectOption<T>[];
  label: string;
  size?: 'sm' | 'md';
  disabled?: boolean;
  align?: 'start' | 'center' | 'end';
  className?: string;
  menuClassName?: string;
}) {
  const current = options.find((o) => o.value === value) ?? options[0];
  return (
    <Menu>
      <MenuTrigger asChild>
        <button
          type="button"
          aria-label={label}
          disabled={disabled}
          className={cn(
            'inline-flex shrink-0 select-none items-center justify-between gap-2 rounded-[10px] border border-line-strong bg-surface text-left font-medium text-fg shadow-card transition hover:border-faint hover:bg-subtle/40 focus-visible:border-brand focus-visible:shadow-ring focus-visible:outline-none disabled:pointer-events-none disabled:opacity-60',
            size === 'sm' ? 'h-8 px-2.5 text-xs' : 'h-9 px-3 text-sm',
            className,
          )}
        >
          <span className="truncate">{current?.label ?? value}</span>
          <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted" aria-hidden />
        </button>
      </MenuTrigger>
      <MenuContent align={align} className={cn('min-w-[160px]', menuClassName)}>
        {options.map((opt) => {
          const selected = opt.value === value;
          return (
            <MenuItem
              key={opt.value}
              onSelect={() => onChange(opt.value)}
              className={cn(selected && 'bg-brand-soft/60 font-semibold text-brand-ink')}
            >
              <span className="flex items-center justify-between gap-3">
                <span className="min-w-0">
                  <span className="block truncate">{opt.label}</span>
                  {opt.description ? (
                    <span className="block text-[11px] font-normal text-muted">
                      {opt.description}
                    </span>
                  ) : null}
                </span>
                {selected ? <Check className="h-3.5 w-3.5 shrink-0 text-brand-ink" /> : null}
              </span>
            </MenuItem>
          );
        })}
      </MenuContent>
    </Menu>
  );
}

/* -------------------------------------------------------------------------------------------- */
/* Form controls                                                                                 */
/* -------------------------------------------------------------------------------------------- */

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(
  function Input({ className, ...rest }, ref) {
    return (
      <input
        ref={ref}
        className={cn(
          'h-10 w-full rounded-[10px] border border-line-strong bg-surface px-3 text-sm text-fg shadow-card transition placeholder:text-faint hover:border-faint focus:border-brand focus:outline-none focus:shadow-ring disabled:opacity-60',
          className,
        )}
        {...rest}
      />
    );
  },
);

export function Field({
  label,
  hint,
  error,
  htmlFor,
  children,
}: {
  label: string;
  hint?: string;
  error?: string | null;
  htmlFor: string;
  children: ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={htmlFor} className="text-[13px] font-medium text-fg">
        {label}
      </label>
      {children}
      {error ? (
        <p role="alert" className="text-xs text-danger">
          {error}
        </p>
      ) : hint ? (
        <p className="text-xs text-muted">{hint}</p>
      ) : null}
    </div>
  );
}

export function Switch({
  checked,
  onCheckedChange,
  label,
  disabled,
}: {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onCheckedChange(!checked)}
      className={cn(
        'relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors duration-200 disabled:opacity-50',
        checked ? 'bg-brand' : 'bg-line-strong',
      )}
    >
      <span
        className={cn(
          'inline-block h-4 w-4 rounded-full bg-white shadow-card transition-transform duration-200',
          checked ? 'translate-x-[18px]' : 'translate-x-0.5',
        )}
      />
    </button>
  );
}

export function Segmented<T extends string>({
  value,
  onChange,
  options,
  label,
  className,
  disabled,
}: {
  value: T;
  onChange: (value: T) => void;
  options: Array<{ value: T; label: string; content: ReactNode }>;
  label: string;
  className?: string;
  disabled?: boolean;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={cn('inline-flex rounded-[10px] bg-subtle p-0.5', className)}
    >
      {options.map((opt) => (
        <button
          key={opt.value}
          type="button"
          role="radio"
          aria-checked={value === opt.value}
          aria-label={opt.label}
          title={opt.label}
          disabled={disabled}
          onClick={() => onChange(opt.value)}
          className={cn(
            'flex h-7 min-w-7 flex-1 items-center justify-center whitespace-nowrap rounded-lg px-3 text-xs font-semibold transition-all disabled:opacity-50',
            value === opt.value ? 'bg-surface text-fg shadow-card' : 'text-muted hover:text-fg',
          )}
        >
          {opt.content}
        </button>
      ))}
    </div>
  );
}

/* -------------------------------------------------------------------------------------------- */
/* Display                                                                                       */
/* -------------------------------------------------------------------------------------------- */

export function Spinner({ className }: { className?: string }) {
  return (
    <Loader2 className={cn('h-5 w-5 animate-spin text-muted', className)} aria-label="Loading" />
  );
}

export function Skeleton({ className }: { className?: string }) {
  return (
    <div
      aria-hidden
      className={cn(
        'animate-shimmer rounded-lg bg-[linear-gradient(90deg,rgb(var(--subtle))_25%,rgb(var(--hover))_50%,rgb(var(--subtle))_75%)] bg-[length:200%_100%]',
        className,
      )}
    />
  );
}

export function Avatar({
  name,
  label,
  color,
  size = 'md',
  className,
}: {
  name: string;
  /** Tooltip/accessible text when it differs from the name (e.g. "Ada (you)"). */
  label?: string;
  color?: string;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}) {
  const dim =
    size === 'sm' ? 'h-6 w-6 text-[10px]' : size === 'lg' ? 'h-10 w-10 text-sm' : 'h-8 w-8 text-xs';
  return (
    <span
      title={label ?? name}
      aria-label={label ?? name}
      style={color ? { backgroundColor: color } : undefined}
      className={cn(
        'inline-flex shrink-0 select-none items-center justify-center rounded-full font-semibold text-white ring-2 ring-surface',
        !color && 'bg-brand text-brand-fg',
        dim,
        className,
      )}
    >
      {initials(name)}
    </span>
  );
}

export function Badge({
  tone = 'neutral',
  children,
  className,
}: {
  tone?: 'neutral' | 'brand' | 'success' | 'warn';
  children: ReactNode;
  className?: string;
}) {
  const tones = {
    neutral: 'bg-subtle text-muted',
    brand: 'bg-brand-soft text-brand-ink',
    success: 'bg-success-soft text-success',
    warn: 'bg-warn-soft text-warn',
  } as const;
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold capitalize',
        tones[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: ReactNode;
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex animate-fade-in flex-col items-center justify-center rounded-3xl border border-dashed border-line-strong bg-surface/60 px-6 py-16 text-center">
      <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-soft text-brand-ink">
        {icon}
      </div>
      <h3 className="text-base font-semibold">{title}</h3>
      {description ? <p className="mt-1 max-w-sm text-sm text-muted">{description}</p> : null}
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}

export function LogoMark({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex h-8 w-8 items-center justify-center rounded-[10px] bg-gradient-to-br from-[#7a64f5] to-[#5b46d6] text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.25),0_2px_6px_rgb(91_70_214/0.35)]',
        className,
      )}
      aria-hidden
    >
      <svg
        viewBox="0 0 24 24"
        className="h-[55%] w-[55%]"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <rect x="3.5" y="3.5" width="10" height="10" rx="2.5" />
        <circle cx="15.5" cy="15.5" r="5" />
      </svg>
    </span>
  );
}

/* -------------------------------------------------------------------------------------------- */
/* Modal                                                                                         */
/* -------------------------------------------------------------------------------------------- */

export function Modal({
  open,
  onOpenChange,
  title,
  description,
  children,
  className,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 animate-fade-in bg-fg/25 backdrop-blur-[3px]" />
        <Dialog.Content
          className={cn(
            'fixed left-1/2 top-1/2 z-50 max-h-[90vh] w-[calc(100vw-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 animate-scale-in overflow-y-auto rounded-3xl bg-surface p-6 shadow-pop focus:outline-none focus-visible:ring-0 focus-visible:ring-offset-0',
            className,
          )}
        >
          <div className="flex items-start justify-between gap-4">
            <div>
              <Dialog.Title className="text-lg font-semibold tracking-tight">{title}</Dialog.Title>
              <Dialog.Description
                className={cn('mt-1 text-sm text-muted', !description && 'sr-only')}
              >
                {description ?? title}
              </Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <IconButton label="Close" className="-mr-2 -mt-1" noTooltip>
                <X className="h-4 w-4" />
              </IconButton>
            </Dialog.Close>
          </div>
          <div className="mt-5">{children}</div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
