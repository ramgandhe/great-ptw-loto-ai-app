import { Button as ButtonPrimitive } from "@base-ui/react/button"
import { cva, type VariantProps } from "class-variance-authority"

import { cn } from "@/lib/utils"

/** Decision colours. Solid is the chosen action. Quiet is the same action before it is chosen. */
export const statusActionClass = {
  success: {
    quiet:
      "border-(--status-success) bg-(--status-success-bg) text-(--status-success) hover:bg-[color-mix(in_oklch,var(--status-success-bg),var(--status-success)_14%)] focus-visible:ring-(--status-success)/30",
    solid:
      "border-(--status-success) bg-(--status-success) text-(--status-success-bg) hover:bg-[color-mix(in_oklch,var(--status-success),black_10%)] focus-visible:ring-(--status-success)/30",
  },
  warning: {
    quiet:
      "border-(--status-warning) bg-(--status-warning-bg) text-(--status-warning) hover:bg-[color-mix(in_oklch,var(--status-warning-bg),var(--status-warning)_14%)] focus-visible:ring-(--status-warning)/30",
    solid:
      "border-(--status-warning) bg-(--status-warning) text-(--status-warning-bg) hover:bg-[color-mix(in_oklch,var(--status-warning),black_10%)] focus-visible:ring-(--status-warning)/30",
  },
  danger: {
    quiet:
      "border-(--status-danger) bg-(--status-danger-bg) text-(--status-danger) hover:bg-[color-mix(in_oklch,var(--status-danger-bg),var(--status-danger)_14%)] focus-visible:ring-(--status-danger)/30",
    solid:
      "border-(--status-danger) bg-(--status-danger) text-(--status-danger-bg) hover:bg-[color-mix(in_oklch,var(--status-danger),black_10%)] focus-visible:ring-(--status-danger)/30",
  },
} as const

const buttonVariants = cva(
  "group/button inline-flex shrink-0 items-center justify-center rounded-lg border border-transparent bg-clip-padding text-sm font-medium whitespace-nowrap transition-[color,background-color,border-color,box-shadow,transform] outline-none select-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 active:not-aria-[haspopup]:translate-y-px disabled:pointer-events-none disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground hover:bg-primary/80",
        outline:
          "border-input bg-card hover:bg-input-fill hover:text-foreground aria-expanded:bg-input-fill aria-expanded:text-foreground",
        secondary:
          "border-input bg-input-fill text-foreground hover:bg-[color-mix(in_oklch,var(--input-fill),var(--foreground)_6%)] aria-expanded:bg-input-fill",
        ghost:
          "hover:bg-muted hover:text-foreground aria-expanded:bg-muted aria-expanded:text-foreground dark:hover:bg-muted/50",
        destructive:
          "bg-destructive text-white hover:bg-[color-mix(in_oklch,var(--destructive),black_12%)] focus-visible:border-destructive/40 focus-visible:ring-destructive/25 dark:text-white dark:hover:bg-[color-mix(in_oklch,var(--destructive),white_12%)]",
        success: statusActionClass.success.solid,
        warning: statusActionClass.warning.solid,
        danger: statusActionClass.danger.solid,
        link: "text-primary underline-offset-4 hover:underline",
      },
      size: {
        default:
          "h-9 gap-2 px-3 has-data-[icon=inline-end]:pr-2.5 has-data-[icon=inline-start]:pl-2.5",
        xs: "h-6 gap-1 rounded-[min(var(--radius-md),10px)] px-2 text-xs in-data-[slot=button-group]:rounded-lg has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3",
        sm: "h-8 gap-1.5 rounded-[min(var(--radius-md),12px)] px-3 text-[0.8rem] in-data-[slot=button-group]:rounded-lg has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2 [&_svg:not([class*='size-'])]:size-3.5",
        lg: "h-10 gap-2 px-4 has-data-[icon=inline-end]:pr-3.5 has-data-[icon=inline-start]:pl-3.5",
        icon: "size-9",
        "icon-xs":
          "size-6 rounded-[min(var(--radius-md),10px)] in-data-[slot=button-group]:rounded-lg [&_svg:not([class*='size-'])]:size-3",
        "icon-sm":
          "size-7 rounded-[min(var(--radius-md),12px)] in-data-[slot=button-group]:rounded-lg",
        "icon-lg": "size-10",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

function Button({
  className,
  variant = "default",
  size = "default",
  ...props
}: ButtonPrimitive.Props & VariantProps<typeof buttonVariants>) {
  return (
    <ButtonPrimitive
      data-slot="button"
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  )
}

export { Button, buttonVariants }
