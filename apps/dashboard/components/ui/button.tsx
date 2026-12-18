import type { ComponentProps } from 'react';
import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function Button({
  variant = 'default',
  className,
  ...props
}: ComponentProps<'button'> & {
  variant?: 'default' | 'primary' | 'ghost';
}) {
  return (
    <button
      className={twMerge(clsx('button', `button-${variant}`, className))}
      {...props}
    />
  );
}
