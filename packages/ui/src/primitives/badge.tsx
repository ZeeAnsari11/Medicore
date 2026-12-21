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
        destructive: 'border-transparent bg-[#FEF3F2] text-[#B42318] dark:bg-[#F04438]/20 dark:text-[#FDA29B]',
        outline: 'text-foreground',
        success: 'border-transparent bg-[#ECFDF3] text-[#067647] dark:bg-[#12B76A]/20 dark:text-[#6CE9A6]',
        warning: 'border-transparent bg-[#FFFAEB] text-[#B54708] dark:bg-[#F79009]/20 dark:text-[#FEC84B]',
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
