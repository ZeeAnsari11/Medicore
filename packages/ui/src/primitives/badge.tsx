import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '../lib/cn';

const badgeVariants = cva(
  'inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold transition-colors focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2',
  {
    variants: {
      variant: {
        default: 'border-transparent bg-primary text-primary-foreground hover:bg-primary/80',
        secondary: 'border-transparent bg-secondary text-secondary-foreground',
        destructive: 'border-transparent bg-[#FDE8E1] text-[#9A3412] dark:bg-[#FF8A6B]/20 dark:text-[#FFB4A0]',
        outline: 'text-foreground',
        success: 'border-transparent bg-[#DDF5EF] text-[#0B6B5F] dark:bg-[#12B5A0]/20 dark:text-[#4FE3C8]',
        warning: 'border-transparent bg-[#FEF0D4] text-[#8A4B05] dark:bg-[#F2B84B]/20 dark:text-[#FCD98A]',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  },
);

export interface BadgeProps extends React.HTMLAttributes<HTMLDivElement>, VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, ...props }: BadgeProps) {
  return <div className={cn(badgeVariants({ variant }), className)} {...props} />;
}

export { Badge, badgeVariants };
